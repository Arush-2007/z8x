# The server

One server with Ubuntu 24.04 runs everything in Docker. The host looks after the database and the bucket for files.

```
visitors ── Caddy (HTTPS) ── web ──┐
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
| `backup/`             | The nightly copy of the database                                                          |
| `build.sh`, `test.sh` | Builds the images, and tries all of this on one computer with Linux. CI runs both         |

## Setting up a server

1. At the domain, point `<domain>`, `www`, `app`, `hooks` and `inbox` at the server with A records. Add no AAAA records: Caddy takes no visitors on IPv6, because Docker would hide their addresses.
2. In the firewall of the host, let in only the ports 22, 80 and 443. In the firewall of the database, let in only the server.
3. Make a key for the deploys, on your own computer: `ssh-keygen -t ed25519 -f z8x-deploy`, without a passphrase. The content of `z8x-deploy.pub` goes to the server in step 4, and the content of `z8x-deploy` to GitHub in step 6. Then delete both files.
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
7. On GitHub, open Actions > Deploy > Run workflow.

## Deploying

Actions > Deploy > Run workflow puts `main` online. The new web app answers before the old one stops, so visitors notice nothing. The worker hands its runs over. If the new version does not start, the old one runs again and the workflow turns red.

A change of the database only adds, so the version before also works with the new tables. That is what makes `./manage.sh rollback` safe.

## What tells us that something is wrong

- **`https://app.<domain>/health`** answers 200 when all is well. Otherwise it answers 503 and says what is wrong: the database cannot be reached, no worker is alive, or runs wait too long. A service outside must ask it every minute and write to your phone.
- **`BACKUP_PING_URL`** hears from every backup that worked. [healthchecks.io](https://healthchecks.io) writes when one is missing.

## Backups

The host keeps its own backups of the database. They are the first choice when something is lost, because they can go back to any minute. Ours are for the day when the host itself is the problem, such as a closed account.

Every night at 02:00 in India, the whole database is copied, put into an empty one to see that it can be read, and saved in the second bucket for 14 days. `./manage.sh backup now` makes one at once, for example before a risky change.

The large results in the bucket for files are not copied. They only matter to runs that are not over yet, and go after 30 days.

To put a backup back:

1. Make a new, empty database at the host. Set `DATABASE_URL` in `settings.env` to it.
2. `./manage.sh backup list`, and then `./manage.sh backup restore <name>`.
3. `./manage.sh restart`.

It refuses a database that is not empty.

## Before the first customer

Each of these can only be tried on the real server:

- [ ] `./manage.sh status` says that all is well.
- [ ] Port 3000 of the server does not answer from outside.
- [ ] After three wrong passwords, a fourth try says to wait, and somebody on another network can still sign in.
- [ ] One "Forgot password?" email arrives, and one to an address that does not exist does no harm.
- [ ] A saved login works in a step, and the web app cannot open it.
- [ ] A workflow with a result of more than 256 KB runs to its end.
- [ ] `./manage.sh backup now` works, and its copy can be put into an empty database.
- [ ] Stopping the worker with `docker stop z8x-worker-1` brings a message to your phone. `./manage.sh restart` starts it again.
