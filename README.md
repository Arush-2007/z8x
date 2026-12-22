# z8x

z8x is a workflow automation platform. A workflow starts when something happens, such as a form being submitted, a time being reached or a row changing in a sheet, and then runs its steps in order: look something up, decide, ask a person, send a message.

Each published workflow is a version that never changes. Each run is a row in Postgres, and its results are saved around every outside action, so a crash continues the run instead of repeating it.

Built by Arav Jain, with help from Claude.

## Start it on a new computer

Install [Node 24](https://nodejs.org), [Git](https://git-scm.com) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), and open Docker Desktop once so that it is running. Then type these in a terminal. They work in Command Prompt on Windows, and on a Mac or Linux.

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

Open http://localhost:3000 and sign up with any email address and a password of 8 characters or more. No email is sent. `Ctrl+C` stops both programs, and `docker compose down` stops Postgres and keeps its data.

The next time, only `docker compose up -d --wait` and `npm run dev` are needed. After pulling changes, run `npm install` and `npm run db:migrate` first.

If something else already uses port 3000, Next.js picks another one and signing in fails, because `BETTER_AUTH_URL` in `.env` names port 3000. Stop the other program, and start again.

## Settings

`.env.example` explains every setting. In production the web app does not start while a secret is missing or still the example. This makes a real one:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

`SIGN_UP_EMAILS` lists who may sign up. "Continue with Google" and "Continue with GitHub" show once both keys of that app are set.

## Tests

`npm test` runs the tests of the logic. They need Postgres, and make and drop databases of their own.

`npm run test:browser` builds the web app and clicks through it in a real browser, on a database of its own. It also fails when a page downloads more JavaScript than the limit in `tests/browser/page-size.spec.ts`. Install the browser once with `npx playwright install chromium`.

The editor and the pages for connections, settings and runs are not built yet.
