# z8x

z8x is a workflow automation platform. A workflow starts when something happens, such as a form being submitted, a time being reached or a row changing in a sheet, and then runs its steps in order: look something up, decide, ask a person, send a message.

Each published workflow is a version that never changes. Each run is a row in Postgres, and its results are saved around every outside action, so a crash continues the run instead of repeating it.

Built by Arav Jain, with help from Claude.

## Start it on a new computer

**On Windows, first:** Docker needs WSL 2. Right-click Command Prompt or PowerShell, choose "Run as administrator", type `wsl --install`, and restart the computer.

Install [Node 24](https://nodejs.org), [Git](https://git-scm.com) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), and open Docker Desktop so that it is running.

Then type these in a terminal. On Windows, both PowerShell and Command Prompt work. If PowerShell says that "running scripts is disabled on this system", use Command Prompt: in VS Code, choose it from the arrow beside the `+` of the terminal.

```
git clone https://github.com/Arush-2007/z8x.git
cd z8x
npm install
```

Make a file named `.env` with the settings. On Windows:

```
copy .env.example .env
```

On a Mac or Linux:

```
cp .env.example .env
```

Start Postgres, make its tables, and start the web app and the worker together:

```
docker compose up -d --wait
npm run db:migrate
npm run dev
```

Open exactly http://localhost:3000 and sign up with any email address and a password of 8 characters or more. No email is sent. At `127.0.0.1`, or at the "Network" address that `npm run dev` also prints, signing in only says "Invalid origin".

`Ctrl+C` stops both programs. If Windows asks "Terminate batch job (Y/N)?", answer `Y`. `docker compose down` stops Postgres and keeps its data.

The next time, only `docker compose up -d --wait` and `npm run dev` are needed. After pulling changes, run `npm install` and `npm run db:migrate` first, and copy settings that are new in `.env.example` into your `.env`.

If Docker says "ports are not available" or "port is already allocated", another program has port 5432, or Windows keeps it for itself. Set `POSTGRES_PORT=15432` in `.env`, or another free number, and start Postgres again. Everything else reads the port from there, unless `.env` also has a `DATABASE_URL` or `TEST_DATABASE_URL`, which come first. Remove those two lines.

If something else already uses port 3000, Next.js picks another one and signing in fails, because `BETTER_AUTH_URL` in `.env` names port 3000. Stop the other program, and start again.

## Settings

`.env.example` explains every setting. In production the web app does not start while one of these is missing or, except for the last, still the example:

- `WEBHOOK_SECRET_KEY` and `BETTER_AUTH_SECRET`, two different secrets.
- `BETTER_AUTH_URL`, the address people open in their browser.
- `WEBHOOK_DIRECT_URL` and `WEBHOOK_INBOX_URL`, the addresses that webhooks are sent to. Both lead to the web app, and may be the same.
- `KMS_KEY_ARN`, the key in AWS that locks the logins people save. In AWS, the web app may only do `kms:GenerateDataKey` with it, so it can save a login and never read one. The worker may also do `kms:Decrypt`.
- `SIGN_UP_EMAILS`, who may sign up.

This makes a real secret:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

"Continue with Google" and "Continue with GitHub" show once both keys of that app are set.

On your own computer, `LOCAL_MASTER_KEY` takes the place of the key in AWS. Without it everything else works, and saving a login says what is missing.

People log in to other apps with our client id and secret for that app, two settings whose names stand in `packages/core/connections/logins.ts`. Without them, the app is "not available yet". Every app sends people back to `<BETTER_AUTH_URL>/connections/callback`.

## Tests

`npm test` runs the tests of the logic. They need Postgres, and make and drop databases of their own.

`npm run test:browser` builds the web app and clicks through it in a real browser, on a database of its own. It also fails when a page downloads more JavaScript than the limit in `tests/browser/page-size.spec.ts`. Install the browser once with `npx playwright install chromium`.

The settings page is not built yet.
