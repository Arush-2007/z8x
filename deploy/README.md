# The server

One server with Ubuntu 24.04 runs everything in Docker. The host looks after the database and the bucket for files.

```
visitors ── Caddy (HTTPS) ── web ──┐   two copies
                             worker ├── Postgres, at the host
                             backup ┘
worker ── bucket for large results
backup ── bucket for backups, at another company
```

| File                  | What it is                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `setup-server.sh`     | Prepares a new server, once                                                               |
| `settings.example`    | Every setting of the server, with what it is for                                          |
| `manage.sh`           | Deploys, goes back, and shows how it is. Without a word after it, it lists what it can do |
| `compose.yaml`        | The programs, and which settings each one gets                                            |
| `caddy/Caddyfile`     | The addresses, and what is behind them                                                    |
| `backup/`             | The nightly copy of the database, and what a deploy asks the database                     |
| `build.sh`, `test.sh` | Builds the images, and tries all of this on one computer with Linux. CI runs both         |

On the server, everything is in `/opt/z8x`:

| Name                              | What it is                                                                                   |
| --------------------------------- | -------------------------------------------------------------------------------------------- |
| `settings.env`, `database-ca.crt` | The settings, and the certificate of the database. Only these two are filled in              |
| `versions/<version>`              | The files of one version, as they are in this folder                                         |
| `current`, `previous`             | Lead to the version that runs, and to the one before                                         |
| `manage.sh`                       | Leads to the script of the version that runs                                                 |
| `caddy/Caddyfile`                 | What Caddy reads. A deploy puts it there                                                     |
| `deploys.log`                     | What happened in the deploys. GitHub shows only their steps, because everybody can read them |

## Setting up a server

1. At the domain, point `<domain>`, `www`, `app`, `hooks` and `inbox` at the server with A records. Add no AAAA records: Caddy takes no visitors on IPv6, because Docker would hide their addresses.
2. In the firewall of the host, let in only the ports 22, 80 and 443. In the firewall of the database, let in only the server.
3. Make a key for the deploys, on your own computer: `ssh-keygen -t ed25519 -f "$HOME/.ssh/z8x-deploy"`, without a passphrase. Never in a folder of Git. The content of `z8x-deploy.pub` goes to the server in step 4, and the content of `z8x-deploy` to GitHub in step 6. Then delete both files.
4. On the server, as root:

   ```
   curl -fsSLO https://raw.githubusercontent.com/Arush-2007/z8x/main/deploy/setup-server.sh
   bash setup-server.sh '<the content of z8x-deploy.pub>'
   ```
5. Still on the server, fill in the settings, and save a copy of `settings.env` in a password manager:

   ```
   cd /opt/z8x
   ./manage.sh settings
   nano settings.env
   nano database-ca.crt
   ```
6. On GitHub, under Settings > Environments, make the environment `production`, allow only the branch `main`, and add three secrets: `SERVER_ADDRESS`, `SERVER_KEY`, and `SERVER_KNOWN_HOSTS`, which is what `ssh-keyscan <address>` answers.
7. Where the bucket for backups is, switch on versions of files, and delete old ones after 30 days. Then nobody can destroy the backups with the key that lies on the server.
8. On GitHub, open Actions > Deploy > Run workflow.

## Deploying

Actions > Deploy > Run workflow puts `main` online. The new web app answers before the old one stops, so visitors notice nothing. The worker hands its runs over. These steps follow each other, and the first mistake ends the deploy and turns the workflow red:

1. The settings, the database, the buckets and the Caddyfile are checked. Nothing has changed until here.
2. The tables are updated. Each change is one transaction, so one that fails leaves nothing behind, and a corrected version can be deployed at once.
3. Two new copies of the web app start. Once both are healthy, they get all new visits, and only then the old ones stop.
4. The new worker starts, and has to say in the database that it is alive.
5. Caddy gets the new Caddyfile, and `/health` has to answer that all is well.

If one of the steps 3 to 5 fails, the old version runs again, with its own files. What happened is in `deploys.log` on the server.

Between deploys, Caddy asks both copies every 2 seconds. One that hangs or gives errors gets no visits until it answers again, which Caddy notices within about 10 seconds. Nothing restarts it: `./manage.sh status` shows it as `unhealthy`, and `./manage.sh restart` replaces both. The copies share one server, so they do not help when the server itself fails.

A change of the database only adds, so the version before also works with the new tables. That is what makes `./manage.sh rollback` safe. It leaves the tables as they are, and so does `./manage.sh restart`.

## What tells us that something is wrong

- **`https://app.<domain>/health`** answers 200 when all is well. Otherwise it answers 503 and says what is wrong: the database cannot be reached, no worker is alive, or runs wait too long. A service outside must ask it every minute and write to your phone.
- **`BACKUP_PING_URL`** hears from every backup that worked. [healthchecks.io](https://healthchecks.io) writes when one is missing.

## Backups

The host keeps its own backups of the database. They are the first choice when something is lost, because they can go back to any minute. Ours are for the day when the host itself is the problem, such as a closed account.

Every night at 02:00 in India, the whole database is copied, put into an empty one to see that it can be read, locked with `BACKUP_PASSWORD`, and saved in the second bucket for 14 days. `./manage.sh status` says how old the last one is. `./manage.sh backup now` makes one at once, for example before a risky change.

The large results in the bucket for files are not copied. They only matter to runs that are not over yet, and go after one to two months, together with them.

To put a backup back, on this server or on a new one:

1. Make a new, empty database at the host.
2. On a new server, do steps 1 to 6 of "Setting up a server", with the `settings.env` from the password manager instead of a new one. Do not deploy yet, because that would make empty tables.
3. Set `DATABASE_URL` in `settings.env` to the new database.
4. `./manage.sh backup list`, and then `./manage.sh backup restore <name>`. It refuses a database that is not empty.
5. On a new server, deploy now. If it says that the saved logins need another key, the two `LOGIN_` settings are not the ones from the password manager. On the old one, `./manage.sh restart`.

**What happens again then:** everything goes on from the moment of the backup. A run that was sending something at that moment pauses, and a person decides. A run that was waiting or in the queue goes on, also if it has ended since, so its emails and rows can go out a second time. Schedules and checks also start again from there. Whoever puts a backup back should tell the customers. A customer who was deleted after the backup was made is there again, so delete them once more.

## Plans and payments

A new customer has a free trial of 14 days. On the server, `./manage.sh plan:set` gives them another plan or another last day, such as two free months, and `./manage.sh payment:add` enters a payment. Both ask one question after another and save only after `yes`. `./manage.sh customer:delete` deletes a customer for good, with everything they saved. What customers read about paying is `HOW_TO_PAY` in `settings.env`.

## Before the first customer

Each of these can only be tried on the real server:

- [ ] `./manage.sh status` says that all is well.
- [ ] `https://<domain>` and `https://<domain>/privacy` open without signing in. Google asks for both.
- [ ] Port 3000 of the server does not answer from outside.
- [ ] After three wrong passwords, a fourth try says to wait, and somebody on another network can still sign in.
- [ ] One "Forgot password?" email arrives, and one to an address that does not exist does no harm.
- [ ] A saved login works in a step, and the web app cannot open it.
- [ ] A workflow with a result of more than 256 KB runs to its end.
- [ ] `./manage.sh backup now` works, and its copy can be put into an empty database.
- [ ] The log of the first deploy on GitHub shows only the steps.
- [ ] Stopping the worker with `docker stop z8x-worker-1` brings a message to your phone. `./manage.sh restart` starts it again.
