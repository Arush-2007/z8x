# z8x

z8x is a workflow automation platform. A workflow starts when something happens, such as a form being submitted, a time being reached or a row changing in a sheet, and then runs its steps in order: look something up, decide, ask a person, send a message.

Each published workflow is a version that never changes. Each run is a row in Postgres, and its results are saved around every outside action, so a crash continues the run instead of repeating it.

Built by Arav Jain, with help from Claude.

## Edit a step

Open a step and use the pencil to rename it. Choose **+ Field** or type `@<` to search earlier steps. The purple chips show the step and field names. Copying a chip gives its reference as text. A red chip means the step or field could not be found. Code has **Insert a field** for the same, and a formula has the key with the braces.

A node that does one of several things, such as Google Sheets, has them as a menu in its title. **Options** opens extra settings. The three dots beside a comparison open its options. **Escape** closes the innermost panel first. **Save** applies the whole step, including its options. **Cancel** lets you discard changes.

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

Open exactly http://localhost:3000 and sign up with any email address and a password of 8 characters or more. No email is sent on your own computer. Instead, the terminal of `npm run dev` shows each one, so open the link there that confirms your address, and then log in. At `127.0.0.1`, or at the "Network" address that `npm run dev` also prints, signing in only says "Invalid origin".

`Ctrl+C` stops both programs. If Windows asks "Terminate batch job (Y/N)?", answer `Y`. `docker compose down` stops Postgres and keeps its data.

The next time, only `docker compose up -d --wait` and `npm run dev` are needed. After pulling changes, run `npm install` and `npm run db:migrate` first, and copy settings that are new in `.env.example` into your `.env`.

If Docker says "ports are not available" or "port is already allocated", another program has port 5432, or Windows keeps it for itself. Set `POSTGRES_PORT=15432` in `.env`, or another free number, and start Postgres again. Everything else reads the port from there, unless `.env` also has a `DATABASE_URL` or `TEST_DATABASE_URL`, which come first. Remove those two lines.

If something else already uses port 3000, Next.js picks another one and signing in fails, because `BETTER_AUTH_URL` in `.env` names port 3000. Stop the other program, and start again.

### See how fast it really is

`npm run dev` checks and rebuilds the code while you work, so every page is slower there than for customers. To judge the speed, stop it with `Ctrl+C`, leave Postgres running, and start the finished version:

```
npm start
```

The first time it builds for a minute or so. Then open exactly http://127.0.0.1:3001 and sign in with the same email address and password. The workflows are the same ones.

It makes new secrets at every start, so you sign in again each time, and webhooks set up in `npm run dev` do not work here. It is only for this computer, not for customers. It does not see changes to the code until you start it again.

## Settings

`.env.example` explains every setting. In production the web app does not start while one of these is missing or, except for the last, still the example:

- `WEBHOOK_SECRET_KEY` and `BETTER_AUTH_SECRET`, two different secrets.
- `BETTER_AUTH_URL`, the address people open in their browser.
- `WEBHOOK_DIRECT_URL` and `WEBHOOK_INBOX_URL`, the addresses that webhooks are sent to. Both lead to the web app, and may be the same.
- `LOGIN_LOCKING_KEY`, the half of our key that locks the logins people save. The web app can save a login with it, and never read one. Only the worker gets the half that opens them, `LOGIN_OPENING_KEY`.
- `SIGN_UP_EMAILS`, who may sign up.

The worker does not start without `BETTER_AUTH_URL`. Unless that is on `localhost` or `127.0.0.1`, it does not start without `LOGIN_OPENING_KEY`, `RESEND_API_KEY` and `EMAIL_FROM` either, nor without `FILES_BUCKET` and the settings beside it, where large results are kept.

This makes a real secret:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

"Continue with Google" and "Continue with GitHub" show once both keys of that app are set.

On your own computer, also with `npm start`, `LOCAL_MASTER_KEY` takes the place of both halves. Without it everything else works, and saving a login says what is missing.

People log in to other apps with our client id and secret for that app, two settings whose names stand in `packages/core/connections/logins.ts`. Without them, the app is "not available yet". Every app sends people back to `<BETTER_AUTH_URL>/connections/callback`.

For Google, these are the same `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` that "Continue with Google" uses. The worker needs them too, to renew logins. In one project of the [Google Cloud console](https://console.cloud.google.com):

1. Under "APIs & Services", switch on the Google Sheets API, the Google Forms API, the Google Drive API, the Google Picker API and the Gmail API.
2. Under "Credentials", make an OAuth client id of the type "Web application". Under "Authorized JavaScript origins", add `BETTER_AUTH_URL`. Under "Authorized redirect URIs", add `<BETTER_AUTH_URL>/connections/callback` and `<BETTER_AUTH_URL>/api/auth/callback/google`.
3. Under "Credentials", make an API key. Limit it to the websites `<BETTER_AUTH_URL>/*` and `https://docs.google.com/*`, and to the Google Picker API. Google's window needs the second website. This is `GOOGLE_PICKER_KEY`. It opens the window in which people choose a spreadsheet or a form, and their browser can see it.

A Sheets step can open only the spreadsheets that people have chosen in that window, and the Google Forms Trigger only the forms, with the account that the step uses. The window opens only for that. A step also lists the files that its workflow already uses with the same account, and taking one of those needs no window. The worker reads the tabs and the columns, or the questions of a form, with the saved login, so it has to run while somebody fills in such a step. Forms need no permission of their own. The client id and the API key must come from the same project, or Google does not open them for us.

A Send Email step asks for one more permission, `https://www.googleapis.com/auth/gmail.send`, and only when somebody connects an account at such a step. It can send emails and read none. Google calls it [sensitive](https://developers.google.com/workspace/gmail/api/auth/scopes), so before customers use it:

1. Under "Google Auth Platform" > "Data access", add `gmail.send` and `drive.file`.
2. Under "Audience", publish the app. While it is in "Testing", only people on a list can connect, and [every login ends after 7 days](https://support.google.com/cloud/answer/15549945).
3. Ask Google to [verify the app](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification). That needs a domain of our own, a home page and a privacy policy on it, and a video that shows the step. It takes up to 10 days. Until then, people who connect at a Send Email step see the warning "Google hasn't verified this app", and at most 100 people can ever allow it.

## Plans and payments

A new customer gets a free trial of 14 days. After that, their workflows wait until they have paid. `packages/core/limits` holds what each plan has. Prices are not in the code: write them into `HOW_TO_PAY`, which the page Settings > Plan shows, together with how to pay.

Two commands change the plan of a customer. Both ask one question after another, show what they will do, and save it only after `yes`. They name the database first. On the server, they are `./manage.sh payment:add` and `./manage.sh plan:set`, because nothing else can reach its database.

- `npm run payment:add` enters a payment that a customer made to you. It gives them the plan at once and moves its end, with 4 days more than they paid for. What the plan still had is added to it. Runs that were held go on by themselves. If you type the number of the payment, such as the UPI reference, the same one can never be entered twice, also with other spaces or capital letters.
- `npm run plan:set` sets a plan and its last day without a payment, or takes the end away. Use it for a workspace of our own, which should never end, and to correct the end after a wrong payment: the next payment follows the end that you set.

Workspaces from before there were plans are on Basic without an end, so they never stop, and they cannot publish a workflow with an AI step. `npm run plan:set` changes that too.

## Deleting a customer

`npm run customer:delete`, or `./manage.sh customer:delete` on the server, deletes a customer who asks for it: the workspace with everything in it, its files, and the sign-ins of its people. It shows what will go, also the payments, so that you can copy them into your own books first. It deletes only after you have typed the whole email address, and nobody can undo it.

If a step is working at that moment, the command waits until it has ended. If something fails on the way, run it again and search for the id or the name of the workspace, because its people are gone by then.

- The backups still hold the customer until they are deleted as well.
- Connected accounts are deleted here. The customer can also take the permission back at Google, under https://myaccount.google.com/connections.

## Emails

The worker sends every email through [Resend](https://resend.com). The free plan sends 100 a day and 3,000 a month. To set it up, once, before going live:

1. Make an account at https://resend.com.
2. Under Domains, add a domain that you own. Resend shows a few DNS records. Add them where you bought the domain, and wait until Resend says "Verified".
3. Under API Keys, make a key with "Sending access" for that domain. This is `RESEND_API_KEY`.
4. Set `EMAIL_FROM` to a name and an address on that domain, such as `Guideboard <hello@example.com>`.

Every email is first a row in the table `emails`, so none is lost when Resend or the worker is down. If one does not arrive, its row says why in `error`.

## The server

[deploy/README.md](deploy/README.md) says how to set up a server, deploy to it and put a backup back.

## Tests

`npm test` runs the tests of the logic. They need Postgres, and make and drop databases of their own.

`npm run test:browser` builds the web app and clicks through it in a real browser, on a database of its own. It also fails when a page downloads more JavaScript than the limit in `tests/browser/page-size.spec.ts`. Install the browser once with `npx playwright install chromium`.
