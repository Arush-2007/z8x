# z8x

A workflow automation platform. Read the rules before changing anything.

## Rules for every session

- Every workflow follows one pipeline: publish, start, queue, run, save and send, show. Each stage hands the next one a row saved in Postgres. Nothing skips a stage.
- Anything new plugs into a place that already exists: a trigger or action is one folder in `packages/nodes`, an outside tool is an adapter behind a contract, a limit is one entry in `packages/core/limits`, and a screen or alert reads saved rows. If adding one seems to need a change in the engine, stop and ask the owner first.
- TypeScript in strict mode. One repository, two programs: `web` and `worker`.
- Postgres is the only queue and the only source of truth. No Redis, no Inngest, no separate scheduler.
- Only the worker runs workflows or decrypts saved connections. Webhook secrets are calculated in the web app from a separate key, so it can refuse a wrong signature before anything is saved.
- Layers, modelled on the MIRA browser: `packages/core` holds rules and contracts, `packages/adapters` holds Postgres, AWS and Google code, `packages/nodes` holds one folder per integration, `apps` holds the programs. `core` never imports an adapter, a node or an app, and uses only `zod` and `cron-parser` from npm. `nodes` imports only `core`. Nodes of one app may share code in `packages/nodes/shared/<app>`, which imports only `core`. No node imports another node, and `core` never imports `shared`.
- Outside tools are reached through a contract in `core`, and adapters are supplied at start-up so tests can replace them. Add a contract only where a production version and a test version both exist.
- Database trips per run depend on what the run sends outside, never on its number of steps. No query inside a loop over steps or items.
- A saved step is never recalculated or repeated, even if its code has changed since.
- Every query on customer data takes a `workspaceId`. A test with two workspaces checks that neither can reach the other's data.
- A database change only adds. Remove old columns in a later deploy, so old and new code can run side by side.
- Never copy code, node files or table layouts from n8n.
- Do not build anything listed in [After version 1](https://claude.ai/artifact/1HAD6XqrLG3wUZFysJzKfL). If you put something new off, do not build it either: add a row to that document yourself, with why it waits and what should trigger adding it. The pull request does not mention it.
- `guideboard` is reference material. Move its logic and tests over, but not its Inngest code or its node registries.

### Commits and merging

- Work on a branch named after the work, such as `foundations` or `engine`.
- Commit messages and pull requests describe the change only.
- Nothing is merged into `main` without the owner's approval. Ask before every merge, not before every commit. The owner does the merging.
- AI assistance is credited in the README.

## Folder layout

```
apps/web                      Next.js: the website, the editor and incoming webhooks
apps/worker                   Starts startRunLoop, startTriggerLoop, startEmailLoop, startHistoryLoop, startSpreadsheetLoop and startTableLoop
apps/web/account              The Settings and Profile pages
apps/web/approvals            The page where a person answers what a run asks
apps/web/components/long-text.tsx  Text that may not fit. No page cuts text in another way
apps/web/plan                 The Plan page, and the line above every page once a plan has ended
apps/web/dashboard            The dashboard of a workflow. It reads only the lines of the history
apps/web/dashboard/step       The page of one step, with what a click on a line opens. No code for a single node
apps/web/spreadsheets         The button that downloads a month, and the page that the email on the 25th opens
apps/web/editor/panel         The settings panel of every node. No code for a single node
apps/web/editor/panel/rules   The rules that colour a tab, and the page of one rule
apps/web/editor/panel/list    Lists in the panel: a page for each item, and what an item makes of an example
apps/web/editor/naming        The window that asks which value names each run
packages/core/contracts       What core needs from outside, and the shapes of saved rows
packages/core/engine          The run loop: claims runs, runs their steps, saves the results
packages/core/triggers        The trigger loop, the webhook intake and schedule times
packages/core/emails          The email loop: what the owner is told, and sending every email that waits
packages/core/history         The history loop: writes what the dashboards show, from saved rows
packages/core/spreadsheets    The spreadsheet loop: writes an Excel file with the runs of a month
packages/core/tables          The table loop: reads the tabs and columns of a sheet for the settings panel
packages/core/limits          Every limit, one entry each
packages/core/columns         The names of a table's columns, for steps and for the panel
packages/core/compare         The question that Condition, Switch and other nodes ask about a value
packages/core/connections     The list of logins, and the rules for keys, accounts and renewing
packages/core/dates           Reading dates that people write, and comparing them
packages/core/node-format     defineNode, the outcomes, the errors, the list of nodes
packages/core/references      @<step.field>@: filling them in, and checking them and the lines at publish time
packages/adapters/index.ts    Chooses which version of each contract the programs use. One line each
packages/adapters/postgres    Prisma schema, migrations, client, queries and the NOTIFY channel name
packages/adapters/postgres/runs         The queue and the step results, in single statements
packages/adapters/postgres/memory       What a workflow has seen before
packages/adapters/postgres/history      The lines of the dashboards. They stay when their run is deleted
packages/adapters/postgres/spreadsheets  What goes into the spreadsheet of a month, and its file in parts
packages/adapters/postgres/tables       What the settings panel asks the worker to read
packages/adapters/postgres/connections  Saved logins. The web app's part never returns a secret
packages/adapters/postgres/owner        What only the owner's commands read and change, in every workspace
packages/adapters/keys        Seals logins with our own pair of keys. The half that opens them is only for the worker
packages/adapters/local       Files on disk, and the key for logins on a developer's computer
packages/adapters/http        The web client that every node uses
packages/adapters/sandbox     Runs customer code on threads of its own
packages/adapters/aws         Files in S3 or a host like it, and a key for logins in KMS, which we do not use
packages/adapters/resend      Sends the emails
packages/adapters/google      Empty until its adapter is built. Google's window for choosing a file is in apps/web/editor/panel/google
packages/nodes/<type>         One node. The folder's name is the node's type
packages/nodes/shared/<app>   Code that several nodes of one app use. No node
deploy                        The server: its programs, settings, deploys and backups
scripts/list-nodes.mjs        Builds the list of nodes from the folders
scripts/start.ts              Starts the built web app and worker on this computer
scripts/owner                 The owner's commands for plans, payments and deleting a customer
tests                         Tests that need a database or several packages
```

Other tests sit next to the code they test, as `*.test.ts`.

## Commands

| To                                                        | Run                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------------- |
| Start Postgres                                            | `docker compose up -d --wait`, after `cp .env.example .env`      |
| Install, and generate the Prisma client and the node list | `npm install`                                                    |
| Create the tables                                         | `npm run db:migrate`                                             |
| Make a new migration                                      | `npm run migrate:new -w @z8x/adapters -- <name>`                 |
| Run the production version on this computer, on port 3001 | `npm start`                                                      |
| Check everything CI checks                                | `npm run lint && npm run typecheck && npm test && npm run build` |
| Try the deploy on a computer with Linux and Docker        | `deploy/build.sh test && deploy/test.sh`                         |
| Fix formatting                                            | `npm run format`                                                 |
| Enter a payment that a customer made by hand              | `npm run payment:add`                                            |
| Set a plan and its end without a payment                  | `npm run plan:set`                                               |
| Delete a customer for good, with everything they saved    | `npm run customer:delete`                                        |

To see the settings panels alone, start the web app, run `WEB=http://localhost:3000 npx tsx tests/browser/panel-page.ts` and open http://localhost:3101.

## Adding a login for an app

Add one entry to `packages/core/connections/logins.ts`. The Credentials page, the settings panel, logging in and renewing all read it. Name its `app` in the node's `connection`. For an app people log in at, add its two settings to `.env.example`.

## Adding a node

1. Make the folder `packages/nodes/<type>` with an `index.ts` that exports `defineNode({...})` by default. `format-text` is an example.
2. Import only from `@z8x/core`, including `z`, and from `../shared/<app>`. The build fails otherwise.
3. Name every setting that is a formula or code in `neverFilled`, and take the values it uses in separate settings.
4. If it asks an AI, set `usesAi`, because not every plan has such steps.
5. Say what the dashboards show in `dashboard`. `about` is the first word of the titles on the page of the step, such as “Email”. A value that must be seen for a year, such as the address of an email, is named in `output` or `settings`. `numbers` is what people count of it, such as emails sent, `lines` is the sentence for each thing it did, and `content` is what a click on that opens. The pages show those without code of their own.
6. Add an `example.ts` with `settings` that work, the `output` they give, and `badSettings` that are refused. `tests/every-node.test.ts` runs it, and lists what else a node may need there, such as the `answer` of an app, what a trigger that watches something sees when it `looks`, or the `outcome` of a node that waits.
7. If its settings name a table in an app, such as a tab of a spreadsheet, add `readTable`. The panel shows with it what the table is like now. The worker calls it, with the saved login.
8. For a list whose items have many settings, set `pages` on its field, and give the settings a `summary`. With `tryIt`, the panel shows what an item makes of an example. `format-text` has all three.
9. When the output changes, export a list with the new version and the old one, as in `format-text`: `export default [v2, v1]`.
