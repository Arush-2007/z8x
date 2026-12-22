# z8x

z8x is a workflow automation platform. A workflow starts when something happens, such as a form being submitted, a time being reached or a row changing in a sheet, and then runs its steps in order: look something up, decide, ask a person, send a message.

Each published workflow is a version that never changes. Each run is a row in Postgres, and its results are saved around every outside action, so a crash continues the run instead of repeating it.

Built by Arav Jain, with help from Claude.

## Run it locally

You need Node 24 and Docker.

```bash
cp .env.example .env
docker compose up -d --wait
npm install
npm run db:migrate
npm run dev:web
npm run dev:worker
```

`npm test` runs the tests. They need the database, and make their own copies of it.

The engine, the triggers and the editor are not built yet.
