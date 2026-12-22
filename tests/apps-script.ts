import { Worker } from "node:worker_threads";

export interface FormAnswer {
  id: string;
  email: string;
  answers: Record<string, string | string[]>;
  /** When it was sent, in milliseconds. */
  at: number;
}

export interface ScriptRequest {
  url: string;
  method: string;
  contentType: string;
  payload: string;
  headers: Record<string, string>;
}

/** Null when the server cannot be reached. */
export type Server = (
  request: ScriptRequest,
  now: number,
) => Promise<{ status: number; text: string } | null>;

/** What Google keeps between two calls of a script. */
interface World {
  now: number;
  slept: number;
  properties: Record<string, string>;
  storageIsFull: boolean;
  responses: FormAnswer[];
  triggers: { name: string; kind: string }[];
}

type Call = "setup" | "onFormSubmit" | "sendWaiting";

/**
 * A Google Form with a script pasted into it, and a clock that the test moves.
 * It runs the script that customers get, not a copy, because a script that was
 * never run has failed before without anyone noticing.
 */
export class FakeForm {
  world: World;
  /** Errors, which Google emails to the owner of the form. */
  emails: string[] = [];

  constructor(
    private readonly script: string,
    private readonly server: Server,
    now = Date.parse("2027-01-01T09:00:00Z"),
  ) {
    this.world = {
      now,
      slept: 0,
      properties: {},
      storageIsFull: false,
      responses: [],
      triggers: [],
    };
  }

  async submit(id: string, answers: FormAnswer["answers"], email = "") {
    this.world.responses.push({ id, email, answers, at: this.world.now });
    for (const { name, kind } of this.world.triggers) {
      if (kind === "submit") await this.run(name as Call, id);
    }
  }

  /** Lets time pass, and calls the timers that come due. */
  async passHours(hours: number) {
    for (let hour = 0; hour < hours; hour++) {
      this.world.now += 60 * 60 * 1000;
      for (const { name, kind } of this.world.triggers) {
        if (kind === "every 1 hours") await this.run(name as Call);
      }
    }
  }

  waiting(): number {
    return Object.keys(this.world.properties).length;
  }

  run(call: Call, eventId?: string): Promise<void> {
    const shared = new SharedArrayBuffer(64 * 1024);
    const signal = new Int32Array(shared, 0, 2);
    const worker = new Worker(
      new URL("./apps-script-worker.mjs", import.meta.url),
      {
        workerData: {
          script: this.script,
          call,
          eventId,
          world: this.world,
          shared,
        },
      },
    );
    return new Promise((resolve, reject) => {
      worker.on("error", reject);
      worker.on("message", async (message) => {
        if (message.done) {
          this.world = message.done.world;
          if (message.done.thrown) this.emails.push(message.done.thrown);
          resolve();
          return;
        }
        try {
          // What Google would still have if it stopped the script here.
          this.world = message.world;
          const answer = await this.server(message.request, message.world.now);
          const bytes = new TextEncoder().encode(JSON.stringify(answer));
          new Uint8Array(shared, 8).set(bytes);
          Atomics.store(signal, 1, bytes.length);
          Atomics.store(signal, 0, 1);
          Atomics.notify(signal, 0);
        } catch (error) {
          reject(error);
        }
      });
    });
  }
}
