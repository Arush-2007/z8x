import type { z } from "zod";
import type { CodeRunner } from "../contracts/code-runner";
import type { Connection } from "../contracts/connection-store";
import type { HttpRequest, HttpResponse } from "../contracts/http-client";
import type { ResourceChange } from "../contracts/items";
import type { Json, JsonObject } from "../contracts/json";
import type {
  AskedTable,
  FoundForm,
  FoundTable,
} from "../contracts/table-store";
import type { FailedItem, InputItem, OutputItem } from "./items";

/** The saved sign-in a node needs. */
export interface ConnectionNeed {
  /** Such as `google` or `telegram`. */
  app: string;
  /** Only what this node needs, never more. */
  scopes?: string[];
  /** The node also works without one. Its `connection` is then null. */
  optional?: boolean;
}

/** The only things a node may use to reach the outside. */
export interface NodeTools {
  /** The engine has already told it which connection the node uses. */
  http: { send(request: HttpRequest): Promise<HttpResponse> };
  files: {
    /** `id` comes from a workflow input or from `save` in an earlier step. */
    read(id: string): Promise<{ name: string; data: Uint8Array }>;
    save(file: {
      name: string;
      contentType: string;
      data: Uint8Array;
    }): Promise<{ id: string }>;
  };
  code: CodeRunner;
  /**
   * For a `write` that is halfway, such as one that has put in a row and not yet
   * filled it. The engine could only call it again from the start, which would
   * repeat the first half. So it goes on by itself, or fails for good and says
   * what is unfinished.
   */
  halfway: {
    /**
     * Renews the login of this step and returns it. `http` uses it from then on.
     * All who ask during one call share one renewal, so a login that is refused
     * after it stays refused.
     *
     * Throws a `SignInExpiredError` when the person must log in again, and a
     * `TemporaryError` or `BusyError` when asking later may help.
     */
    renewLogin(): Promise<Connection>;
    /**
     * Waits, and returns true. Returns false as soon as the worker is stopping:
     * then there is no time left to try again.
     */
    wait(ms: number): Promise<boolean>;
  };
  memory: {
    /** Returns the keys that this step has remembered before. */
    seen(keys: string[]): Promise<Set<string>>;
  };
  /**
   * The same in every run and after every change of the step, and another one for
   * every other step, also in a copy of the workflow. For what a step leaves in an
   * app and has to find again.
   */
  stepId: string;
  /** The workspace's own, for a time that names no other. Such as `Asia/Kolkata`. */
  timeZone: string;
}

/** Why a step that waited is called again. */
export type Resumed =
  | { after: "wait" }
  | {
      after: "ask";
      answer: "approved" | "rejected" | "expired";
      /**
       * What the person approved, with their changes. Null if they did not. Go on
       * with this and not with the settings, which may be others by now.
       */
      edits: Json;
    };

type Needed = ConnectionNeed | undefined;

/** A connection when the node declares one, otherwise null. An optional one may be null too. */
type ConnectionFor<Need extends Needed> = Need extends ConnectionNeed
  ? Need extends { optional: true }
    ? Connection | null
    : Connection
  : null;

export interface RunArgs<Input, Output, Need extends Needed = Needed> {
  /** Never empty. A `write` receives at most `atOnce` items. */
  items: InputItem<Input, Output>[];
  connection: ConnectionFor<Need>;
  tools: NodeTools;
  /** Null the first time. Set when the step waited, or asked a person. */
  resumed: Resumed | null;
}

/** Saved together with the result. */
interface Extras {
  /** Keys that `tools.memory.seen` reports from now on. */
  remember?: string[];
}

/** Goes on with these items. An empty list ends this path of the workflow. */
export interface ItemsResult<Output> {
  outcome?: undefined;
  items: (OutputItem<Output> | FailedItem)[];
}

/** What a node may ask of the engine. This list is fixed. */
export type Outcome<Output> =
  /** Sleeps until then, and calls the node again with `resumed`. */
  | { outcome: "wait"; until: Date }
  /**
   * Asks a person, and calls the node again with their answer. The content is a
   * `Question` from `packages/core/engine`.
   */
  | { outcome: "ask"; content: Json; expiresAt: Date }
  /** Each item continues as its own run. Only for a node with `splits`. */
  | { outcome: "split"; items: OutputItem<Output>[] }
  /** There is nothing to do. The run ends quietly, not as a failure. */
  | { outcome: "stop" };

export type NodeResult<Output> = (ItemsResult<Output> | Outcome<Output>) &
  Extras;

type Run<Input, Output, Need extends Needed, More = unknown> = (
  args: RunArgs<Input, Output, Need>,
) => Promise<NodeResult<Output> & More> | (NodeResult<Output> & More);

/**
 * One plain web request, described as data. Texts in it may hold
 * `@<input.field>@`, `@<connection.secret>@` and `@<item.key>@`, and texts in
 * `result` may also hold `@<response.body.field>@`. A text that is only one
 * reference keeps the value's type. The engine sends it once per item.
 */
export interface RequestDescription {
  method: HttpRequest["method"];
  url: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: Json;
  /** The item to return. It must fit the `output` schema. */
  result: JsonObject;
}

export interface WebhookRequest {
  method: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  /** The exact bytes received, because signatures cover them. */
  body: Uint8Array;
}

/** One start of a workflow, with the items its trigger gives. */
export interface Started<Output> {
  items: Output[];
  /** The same if the app reports this event again, so it starts only one run. */
  key: string;
}

export interface CheckArgs<Input, Need extends Needed = Needed> {
  resource: string;
  /** Every trigger watching this resource, so one read can serve them all. */
  watchers: { id: string; input: Input }[];
  /** Null the first time: only record what is there, and start nothing. */
  snapshot: Json;
  connection: ConnectionFor<Need>;
  tools: Pick<NodeTools, "http">;
}

export interface CheckResult<Output> {
  /** What was seen this time. The next check compares with it. */
  snapshot: Json;
  /**
   * What a person should know although the look worked, such as one of several
   * watched tabs that no longer exists. It is shown beside the trigger.
   */
  problem?: string;
  found: (Started<Output> & {
    watcherId: string;
    /**
     * Everything that changed, such as each cell of a row. The trigger loop
     * compares each one with the workflow's own changes. If all of them are its
     * own, it does not start. If only some are, it starts one round deeper. An
     * empty list always starts it.
     */
    changes: ResourceChange[];
  })[];
}

export type Start<Input, Output, Need extends Needed = Needed> =
  | { kind: "manual" }
  /**
   * `cron` is a five-field expression, read in `timeZone`, such as Asia/Kolkata.
   * Without one, it is read in the workspace's own time zone.
   */
  | {
      kind: "schedule";
      schedule(input: Input): { cron: string; timeZone?: string };
    }
  | {
      kind: "webhook";
      /**
       * Checks that the request came from the app, before anything is saved.
       * `secret` is this webhook's own. The web app calculates it.
       */
      verify(args: {
        request: WebhookRequest;
        input: Input;
        secret: string;
      }): boolean | Promise<boolean>;
      /** Null when the request is genuine but should not start a run. */
      read(args: {
        request: WebhookRequest;
        input: Input;
      }): Started<Output> | null;
      /** Whether the app sends a webhook again after we fail to answer. */
      senderTriesAgain: boolean;
      /**
       * What the customer needs to set the webhook up, such as a script to paste
       * into Google Forms. Leave it out when the address alone is enough.
       */
      setupText?(webhook: { address: string; secret: string }): string;
    }
  | {
      kind: "check";
      /** Names the watched resource. Begin with the app: `google-sheets:<id>`. */
      resource(input: Input): string;
      check(args: CheckArgs<Input, Need>): Promise<CheckResult<Output>>;
    };

/**
 * How a value is kept.
 * - `value`: that of the first item, as it is.
 * - `address`: the same for a web address, without what follows a “?” or “#” and
 *   without a password in it, because keys often stand there.
 * - `length`: how many entries the lists of all items have together.
 * - `range`: `{ least, most, sum }` of the numbers of all items.
 */
export type KeptAs = "value" | "address" | "length" | "range";

/** Holds for a line with this kept value, or for one that took this branch. */
export type OnlyWhen<Kept extends string = string> =
  { kept: Kept; is: string } | { branch: string };

/**
 * What a number of the dashboard counts.
 * - `done`: what went well. Each email of a node that sends something, otherwise
 *   each time the node ran.
 * - `items`: the items that it gave.
 * - `arrived`: the items that it got.
 * - `left-out`: the items that it got and did not pass on.
 * - `different`: how many different people the kept value `of` has named. One
 *   with commas is a list.
 *
 * These stand only on the page of the step:
 * - `waiting`: how many runs wait in it now.
 * - `runs-worked` and `runs-failed`: how the runs that a split made have ended.
 * - `least`, `average` and `most`: of the kept range `of`.
 */
export type Counted<Kept extends string = string> = {
  /** What people read after the number, such as “email sent” and “emails sent”. */
  one: string;
  many: string;
  /** Beside other numbers of the node, such as “added” for “rows added”. */
  short?: string;
  /** What people start such a workflow for. It stands at the top of its page. */
  isMain?: true;
} & (
  | {
      count: "done" | "items" | "arrived" | "left-out";
      when?: OnlyWhen<Kept>;
    }
  | { count: "waiting" | "runs-worked" | "runs-failed" }
  | { count: "different" | "least" | "average" | "most"; of: Kept }
);

/**
 * What the page of a step says for each thing that it did, such as “Row 214 added
 * to Enquiries”. These stand for values in `text` and `below`:
 * - `{rowNumber}`: a kept value. `{result.least}` is a part of one.
 * - `{setting.seen.tab}`: a setting, as it was written then.
 * - `{items}`, `{arrived}` and `{left-out}`: as in `Counted`.
 * - `{branch}`: the name of the branch that it took.
 * - `{took}` and `{ended}`: how long it took, and when it ended.
 * - `{worked}`: how many of the runs that a split made have worked.
 *
 * `{items|row|rows}` adds the word for one or for many, and `{time|clock}` gives
 * the hour of a time.
 */
export interface LineWords<Kept extends string = string> {
  /** The small label in front, such as “Added”. */
  label: string;
  /**
   * It follows the name of the run. If it begins with a small letter, it goes on
   * with that, as in “Z-1122 went to True”.
   */
  text: string;
  /** In small letters below it, such as the subject of an email. */
  below?: string;
  when?: OnlyWhen<Kept> | { status: "failed" } | { items: 1 };
  /** Nothing went wrong, but nothing was done, such as “Not found”. */
  isQuiet?: true;
}

/**
 * What a click on a line opens. It is read from the run, so it is there only as
 * long as that.
 * - `rows`: the row of a sheet in each item, with its `rowNumber`.
 * - `fields`: a record, such as the questions of a form with their answers.
 * - `text`: such as the answer of an AI.
 */
export type LineContent<Setting extends string = string, Field = string> = {
  /** On the button after “View”, for one item and for several. */
  one: string;
  many: string;
  /** Of the popup. It may have values as in `LineWords`. */
  title: string;
  field: Field;
  when?: { branch: string };
} & (
  | { kind: "fields" | "text" }
  | {
      kind: "rows";
      /**
       * The cells to mark: every one, those whose columns this field of the item
       * names, or those whose columns this setting has. An item with an empty
       * list has all of them marked.
       */
      marked?: "all" | { field: Field } | { setting: Setting };
    }
);

/**
 * What the dashboards keep of everything that the node does. It stays for a year,
 * long after the run is deleted, so name only what a line needs. Plain data,
 * because the browser reads it too.
 */
export interface Dashboard<Input, Output> {
  /** Fields of what it gives. If it failed, the setting of the same name counts. */
  output?: { [Name in keyof Output & string]?: KeptAs };
  /** Settings, with their references filled in. */
  settings?: { [Name in keyof Input & string]?: KeptAs };
  /** The branch for what went wrong, and the fields that together say why. */
  failedWay?: { branch: string; reason: (keyof Output & string)[] };
  /**
   * Its own numbers. Without them, a node with branches shows how many items took
   * each one. Two nodes with the same words are added up at the top of the page.
   */
  numbers?: Counted<(keyof Output | keyof Input) & string>[];
  /**
   * What the titles on the page of the step begin with, such as “Email” for
   * “Email activity” and “Email setup”.
   */
  about: string;
  /**
   * The first one that holds, and whose values are all known, is used. Without
   * any, a line says which branch was taken. One that failed needs no words.
   */
  lines?: LineWords<(keyof Output | keyof Input) & string>[];
  content?: LineContent<keyof Input & string, keyof Output & string>;
  /** Such as an email, if people count and search those and not the runs. */
  each?: {
    one: string;
    many: string;
    /** The kept value that the search looks through, and what people call it. */
    searchBy: (keyof Output | keyof Input) & string;
    searchName: string;
  };
  /** A kept value that is nearly always the same. It stands with the settings. */
  shownOnce?: { kept: keyof Output & string; title: string };
}

/** One of the four that the canvas has in a light and a dark version. */
export type IconColour = "blue" | "amber" | "purple" | "green";

interface Common<Input, Output, Need extends Needed> {
  /** The name of the node's folder. */
  type: string;
  /**
   * Raise it when the output changes, and keep the old version in the folder's
   * list, because saved workflows still use it.
   */
  version: number;
  name: string;
  /** One line for the node picker. */
  description: string;
  /** The name of a Lucide icon, such as `globe`, or of a file in `public/logos`. */
  icon: string;
  /** Of a Lucide icon, on the canvas. Blue without it. A logo has its own. */
  iconColour?: IconColour;
  connection?: Need;
  /**
   * The settings. The panel is built from this schema: `.meta(shown({...}))` says
   * how each setting looks, and `.describe()` on the whole is the text at the top.
   */
  input: z.ZodType<Input>;
  /** Each field needs a title, for the variable picker and the run's history. */
  output: z.ZodType<Output>;
  /**
   * What a table or a form that the settings name is like now, for the settings
   * panel. A node with a field of the kind `google-sheet` or `google-form` needs
   * it. The ids come from the browser.
   */
  readTable?(
    args: Pick<AskedTable, "file" | "tab" | "headingRow"> & {
      connection: ConnectionFor<Need>;
      tools: Pick<NodeTools, "http">;
    },
  ): Promise<FoundTable | FoundForm>;
  /**
   * How many items the node gives.
   * - `one` (the default): at most one for each item it receives. For a trigger,
   *   one per run.
   * - `many`: any number.
   * - `merged`: one, made of all the items it receives. Return it with `merge`.
   *
   * Publishing uses this to check that every reference finds a single item.
   */
  items?: "one" | "many" | "merged";
  /**
   * Settings that are formulas or code, such as `["code"]`. References in them
   * are never filled in, because a value could change what the code does.
   * Publishing refuses them. Take the values in separate settings instead.
   */
  neverFilled?: NoInfer<keyof Input & string>[];
  /**
   * What people see of it on the dashboards. Use a function for a node that does
   * several things. It gets the settings as `branches` does. Read it with
   * `asSetIn`.
   */
  dashboard?:
    | Dashboard<NoInfer<Input>, NoInfer<Output>>
    | ((settings: JsonObject) => Dashboard<NoInfer<Input>, NoInfer<Output>>);
}

type Trigger<Input, Output, Need extends Needed> = {
  start: Start<Input, Output, Need>;
  items?: "one" | "many";
  request?: never;
  run?: never;
  sideEffect?: never;
  ifUnsure?: never;
  atOnce?: never;
  splits?: never;
  branches?: never;
  branchNames?: never;
  usesAi?: never;
};

type ActionCommon = {
  start?: never;
  /**
   * The ways out of a node that chooses a path, such as `["true", "false"]`.
   * Each item then names its branch: `item.output(data, { branch: "true" })`.
   * Use a function when the ways out depend on the settings. It gets them as
   * saved, so it must cope with one that is missing.
   */
  branches?: string[] | ((settings: JsonObject) => string[]);
  /**
   * What people read for each branch, such as the name of a case. The engine does
   * not use it. It gets the settings as `branches` does. A branch without a name
   * is shown as it is.
   */
  branchNames?(settings: JsonObject): Record<string, string>;
  /** Whether it asks an AI. Not every plan has such steps. */
  usesAi?: true;
};

type IfUnsure = "resend" | "ask";

/** `sideEffect` decides when the engine saves the result. */
type Action<Input, Output, Need extends Needed> = ActionCommon &
  (
    | ({
        sideEffect: "none" | "read";
        ifUnsure?: never;
        atOnce?: never;
        /**
         * Everything after this node happens in runs of their own, one for each
         * item. Publishing checks that no other path leads there.
         */
        splits?: true;
      } & RequestOrRun<Input, Output, Need>)
    /** Costs money or cannot be repeated, such as AI. Always returns its cost. */
    | {
        sideEffect: "paid";
        ifUnsure?: never;
        atOnce?: never;
        splits?: never;
        request?: never;
        run: Run<Input, Output, Need, { costUsd: number }>;
      }
    | ({
        sideEffect: "write";
        /**
         * When nobody knows whether it was sent: `resend` if sending twice is
         * harmless or the app ignores repeats, otherwise `ask` a person. Use a
         * function when it depends on the settings. It gets them as `branches`
         * does.
         */
        ifUnsure: IfUnsure | ((settings: JsonObject) => IfUnsure);
        /** Items sent together. Use 1 when a duplicate would embarrass the customer. */
        atOnce?: number;
        splits?: never;
      } & RequestOrRun<Input, Output, Need, { changed?: ResourceChange[] }>)
  );

type RequestOrRun<Input, Output, Need extends Needed, More = unknown> =
  | { request: RequestDescription; run?: never }
  | { run: Run<Input, Output, Need, More>; request?: never };

export type NodeDefinition<
  Input,
  Output,
  Need extends Needed = undefined,
> = Common<Input, Output, Need> &
  (Trigger<Input, Output, Need> | Action<Input, Output, Need>);

/** Any node, for code that handles nodes without knowing their settings. */
// biome-ignore lint/suspicious/noExplicitAny: each node has its own types
export type AnyNode = NodeDefinition<any, any, any>;

/** A node as one step uses it, with the dashboard for the settings of that step. */
// biome-ignore lint/suspicious/noExplicitAny: each node has its own types
export type NodeInStep = AnyNode & { dashboard?: Dashboard<any, any> };

export const asSetIn = (node: AnyNode, settings: JsonObject): NodeInStep => {
  const { dashboard } = node;
  return {
    ...node,
    dashboard:
      typeof dashboard === "function" ? dashboard(settings) : dashboard,
  };
};

/** Items a `write` sends together when it does not say. */
export const DEFAULT_AT_ONCE = 10;

/** Describes one trigger, action or waiting step. Everything else reads this. */
export function defineNode<
  Input,
  Output extends JsonObject,
  const Need extends Needed = undefined,
>(
  node: NodeDefinition<Input, Output, Need>,
): NodeDefinition<Input, Output, Need> {
  if (!Number.isInteger(node.version) || node.version < 1) {
    throw new Error(`${node.type}: version must be 1, 2, 3 and so on`);
  }
  if (
    node.atOnce !== undefined &&
    (!Number.isInteger(node.atOnce) || node.atOnce < 1)
  ) {
    throw new Error(`${node.type}: atOnce must be 1 or more`);
  }
  return node;
}
