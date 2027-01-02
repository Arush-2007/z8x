#!/bin/bash
# Tries everything in this folder on one computer: a database that wants a checked
# certificate, two buckets, deploys while visitors come, versions with every kind of
# mistake, and a backup that is put back on a new server. It needs the four images
# with the tag `test`, as the `deploy` job in ci.yml builds them, and ports 80 and 443.
set -euo pipefail
cd "$(dirname "$0")"
deploy=$PWD

# Containers reach the computer at this address.
HOST=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}')
folder=$(mktemp -d)
visitors=""
remove_server() {
  docker ps --all --quiet --filter label=com.docker.compose.project=z8x |
    xargs --no-run-if-empty docker rm --force >/dev/null 2>&1 || true
  docker network rm z8x_inside >/dev/null 2>&1 || true
  docker volume rm z8x_caddy-data >/dev/null 2>&1 || true
}
stop() {
  [ -z "$visitors" ] || kill "$visitors" 2>/dev/null || true
  remove_server
  sudo ip netns delete z8x-visitors 2>/dev/null || true
  for program in web worker migrate backup; do
    docker tag "z8x-test/$program" "z8x-$program:test" 2>/dev/null || true
  done
  docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^z8x-(web|worker|migrate|backup):(setup|v[0-9]+)$|^z8x-test/' |
    xargs --no-run-if-empty docker rmi >/dev/null 2>&1 || true
  docker rm --force --volumes z8x-test-db z8x-test-s3 >/dev/null 2>&1 || true
}
trap stop EXIT

ok() { echo "  ok: $*"; }
wrong() {
  echo "  WRONG: $*" >&2
  exit 1
}
same() { # <what> <is> <should be>
  [ "$2" = "$3" ] || wrong "$1: $2 instead of $3"
  ok "$1"
}

says() { # <text> <what said it>
  grep -q "$1" <<<"$2" || wrong "Nothing says \"$1\": $2"
}

FILES=(compose.yaml manage.sh settings.example caddy backup)
bring_files() { # <version>, as deploy.yml brings them
  mkdir -p "versions/$1"
  tar --create --directory "$deploy" "${FILES[@]}" | tar --extract --directory "versions/$1"
  # Some of GitHub's computers use port 443 themselves, at another address. So Caddy
  # gets only the two addresses that this test uses, and not every one as on a server.
  sed -i 's/"0\.0\.0\.0:\([^"]*\)"/"127.0.0.1:\1", "10.99.0.1:\1"/g' "versions/$1/compose.yaml"
}
new_server() { # <folder>, as setup-server.sh leaves it
  mkdir "$1"
  cd "$1"
  bring_files setup
  ln -sfn versions/setup/manage.sh manage.sh
}
chmod a+rx "$folder"
new_server "$folder/server"

# Visitors come over a network, as on a server. For a request from the computer
# itself, Docker hides where it came from.
sudo ip netns add z8x-visitors
sudo ip link add z8x-visitors type veth peer name street netns z8x-visitors
sudo ip address add 10.99.0.1/24 dev z8x-visitors
sudo ip link set z8x-visitors up
sudo ip -n z8x-visitors link set street up
for n in 2 3; do sudo ip -n z8x-visitors address add "10.99.0.$n/24" dev street; done

echo "A host for the database and the files"
mkdir tls
(
  cd tls
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout ca.key -out ca.crt -subj /CN=test
  openssl req -newkey rsa:2048 -nodes -keyout db.key -out db.csr -subj /CN=db
  openssl x509 -req -in db.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 2 \
    -extfile <(echo "subjectAltName=IP:$HOST") -out db.crt
) 2>/dev/null
chmod -R a+rX tls
# As few connections as the smallest databases of a host allow.
docker run --detach --name z8x-test-db --publish "$HOST:15433:5432" \
  --volume "$PWD/tls:/tls:ro" --env POSTGRES_PASSWORD=secret --env POSTGRES_DB=z8x \
  --entrypoint sh postgres:17-alpine -c '
    install -o postgres -m 600 /tls/db.key /tmp/db.key
    exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tls/db.crt \
      -c ssl_key_file=/tmp/db.key -c max_connections=22 -c superuser_reserved_connections=3' >/dev/null
docker run --detach --name z8x-test-s3 --publish "$HOST:15434:8080" --entrypoint sh rclone/rclone:1 -c '
  mkdir -p /s3/files /s3/nights /s3/backups &&
  exec rclone serve s3 /s3 --addr :8080 --auth-key test-key-id,test-secret-key --vfs-cache-mode writes' >/dev/null

./manage.sh settings >/dev/null
fill() { sed -i "s|^$1=.*|$1='$2'|" settings.env; }
fill DOMAIN localhost
fill SIGN_UP_EMAILS '*'
fill DATABASE_URL "postgresql://postgres:secret@$HOST:15433/z8x"
fill RESEND_API_KEY unused
fill EMAIL_FROM hello@example.com
for name in FILES BACKUP; do
  fill "${name}_REGION" here
  fill "${name}_ENDPOINT" "http://$HOST:15434"
  fill "${name}_KEY_ID" test-key-id
  fill "${name}_SECRET_KEY" test-secret-key
done
fill FILES_BUCKET files
# Not the one that the backups below go to. The backup of the night would come in
# between when it is 02:00 in India.
fill BACKUP_BUCKET nights
same "settings.env is only for its owner" "$(stat -c %a settings.env)" 600

# A deploy removes the images of all other versions, and must not remove these.
PROGRAMS=(web worker migrate backup)
for program in "${PROGRAMS[@]}"; do docker tag "z8x-$program:test" "z8x-test/$program"; done
bring() { # <version>
  bring_files "$1"
  for program in "${PROGRAMS[@]}"; do docker tag "z8x-test/$program" "z8x-$program:$1"; done
}
instead() { # <program> <version> <Dockerfile lines...>
  printf 'FROM z8x-test/%s\n%s\n' "$1" "$3" | docker build --quiet --tag "z8x-$1:$2" - >/dev/null
}
release() { "versions/$1/manage.sh" release "$1"; } # <version>
details() {
  tail -n "${1:-60}" deploys.log
  ! grep -q "address already in use" <(tail -n 5 deploys.log) ||
    sudo ss --all --tcp --udp --numeric --processes 'sport = :80 or sport = :443'
}
query() { docker exec z8x-test-db psql -U postgres -d "$1" -tAc "$2"; }
bring v1

# For addresses at localhost, Caddy signs certificates itself. This makes its key
# before the first start, so that `manage.sh` can check them as it does on a server.
trust_caddy() {
  docker volume create z8x_caddy-data >/dev/null
  docker run --rm --volume z8x_caddy-data:/data --volume "$PWD:/out" --entrypoint sh caddy:2.11-alpine -c '
    caddy respond --listen :8099 >/dev/null 2>&1 &
    printf "{\n  local_certs\n  skip_install_trust\n}\nlocalhost {\n}\n" >/tmp/Caddyfile
    caddy run --config /tmp/Caddyfile --adapter caddyfile >/dev/null 2>&1 &
    root=/data/caddy/pki/authorities/local/root.crt
    for _ in $(seq 50); do [ -s "$root" ] && break; sleep 0.2; done
    sleep 1; install -m 644 "$root" /out/caddy-root.crt'
  export CURL_CA_FILE=$PWD/caddy-root.crt
}
trust_caddy

echo "The first deploy"
release v1 >log 2>&1 && wrong "It started without the certificate of the database"
says "database-ca.crt is missing" "$(cat log)"
ok "It wants the certificate of the database"
# Of somebody else.
cp caddy-root.crt database-ca.crt
release v1 >log 2>&1 && wrong "It accepted a database with a wrong certificate"
says "Nothing was changed" "$(cat log)"
says "The database does not work" "$(details)"
ok "It refuses a database with a wrong certificate"
cp tls/ca.crt database-ca.crt
cp settings.env right.env
fill LOGIN_LOCKING_KEY "$(openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -outform DER 2>/dev/null |
  openssl pkey -inform DER -pubout -outform DER | base64 -w 0)"
release v1 >log 2>&1 && wrong "It accepted two halves of different keys"
says "not halves of the same key" "$(cat log)"
ok "It wants both halves of the key for logins"
mv right.env settings.env
release v1 >log 2>&1 || wrong "$(details)"
ok "The first version runs"

ask() { # <host> <path> <curl arguments...>
  sudo ip netns exec z8x-visitors curl --silent --cacert "$CURL_CA_FILE" \
    --interface "${FROM:-10.99.0.2}" --resolve "$1:443:10.99.0.1" --max-time 30 \
    --output /dev/null --write-out '%{http_code}' "https://$1$2" "${@:3}"
}

echo "What can be reached"
same "The website answers" "$(ask app.localhost /login)" 200
same "hooks takes webhooks" "$(ask hooks.localhost /webhooks/none --data '{}')" 404
same "inbox has no website" "$(ask inbox.localhost /login)" 404
same "The domain itself has the home page and the privacy policy" "$(ask localhost /) $(ask localhost /privacy)" "200 200"
same "Everything else there leads to the app" "$(ask localhost /login)" 302
same "Nobody signs in at hooks" "$(ask hooks.localhost /api/auth/sign-in/email --json '{}')" 404
same "Only Caddy has open ports" \
  "$(docker ps --filter label=com.docker.compose.project=z8x --format '{{.Names}} {{.Ports}}' | grep -c -e '->')" 1
same "The web app does not know the keys of the files" \
  "$(docker exec z8x-web-1 env | grep -cE 'FILES|BACKUP|RESEND' || true)" 0
same "The worker does not know the keys of the website" \
  "$(docker exec z8x-worker-1 env | grep -cE 'WEBHOOK_SECRET|BETTER_AUTH_SECRET|BACKUP' || true)" 0

same "Only the worker can open saved logins" \
  "$(docker exec z8x-web-1 env | grep -c LOGIN_OPENING || true) $(docker exec z8x-worker-1 env | grep -c LOGIN_OPENING)" "0 1"

echo "Signing in from one address, which both web apps count together"
sign_in() { # <made-up address>
  ask app.localhost /api/auth/sign-in/email --header 'Origin: https://app.localhost' \
    --header "X-Forwarded-For: $1" --header "X-Real-IP: $1" --header "Forwarded: for=$1" \
    --json "{\"email\":\"$1@example.com\",\"password\":\"not-the-password\"}"
}
answers=$(for n in 1 2 3 4 5; do printf '%s ' "$(sign_in "198.51.100.$n")"; done)
same "A made-up address gives no more tries" "$answers" "401 401 401 429 429 "
same "Another visitor can still try" "$(FROM=10.99.0.3 sign_in 198.51.100.9)" 401

echo "Deploys while visitors come"
visit() { # <file>
  while true; do
    echo "page $(ask app.localhost /login)"
    echo "webhook $(ask hooks.localhost /webhooks/none --data '{}')"
  done >"$1"
}
visit visits &
visitors=$!
runs() { # <what> <version>: only it runs, with two web apps and its own files
  local programs
  programs=$(docker ps --all --filter label=com.docker.compose.project=z8x --format '{{.Image}} {{.State}}' |
    grep -v ^caddy | sort | tr '\n' ' ')
  same "$1" "$(basename "$(readlink current)") $programs$(./manage.sh status | tail -n 1)" \
    "$2 z8x-backup:$2 running z8x-web:$2 running z8x-web:$2 running z8x-worker:$2 running {\"ok\":true,\"problems\":[]} 200"
  cmp -s caddy/Caddyfile "versions/$2/caddy/Caddyfile" || wrong "Caddy has the file of another version"
}
release_fails() { # <what> <version> <what it says at the end> <version that runs then>
  ! release "$2" >log 2>&1 || wrong "$1 was accepted"
  says "$3" "$(cat log)"
  runs "$1: $4 runs" "$4"
}
bring v2
release v2 >log 2>&1 || wrong "$(details)"
runs "A second version" v2

back="did not start. Version v2 runs again"
bring v3
instead web v3 'CMD ["node", "-e", "process.exit(1)"]'
release_fails "A web app that ends at once" v3 "$back" v2
bring v4
instead worker v4 'CMD ["node", "-e", "process.exit(1)"]'
release_fails "A worker that ends at once" v4 "$back" v2
bring v5
instead worker v5 'CMD ["node", "-e", "process.on(\"SIGTERM\", process.exit); setInterval(() => {}, 1000)"]'
release_fails "A worker that does nothing" v5 "$back" v2
bring v6
echo "nonsense {" >>versions/v6/caddy/Caddyfile
release_fails "A mistake in the Caddyfile" v6 "Nothing was changed" v2
bring v7
: >versions/v7/compose.yaml
release_fails "Files that did not arrive whole" v7 "are not on this server" v2

echo "Changes of the tables"
with_migration() { # <version> <SQL...>
  bring "$1"
  mkdir -p context
  printf '%s;\n' "${@:2}" >context/migration.sql
  printf 'FROM z8x-test/migrate\nCOPY --chown=node . postgres/migrations/20990101000000_new/\n' >context/Dockerfile
  docker build --quiet --tag "z8x-migrate:$1" context >/dev/null
}
columns() { query z8x "SELECT count(*) FROM information_schema.columns WHERE column_name IN ('first_new', 'second_new')"; }
with_migration v8 'ALTER TABLE runs ADD first_new int' 'ALTER TABLE nowhere ADD second_new int'
release_fails "A change that fails" v8 "The tables could not be updated" v2
says nowhere "$(details)"
same "Nothing of it stays" "$(columns)" 0
./manage.sh restart >log 2>&1 || wrong "$(details)"
runs "The same version starts again" v2
./manage.sh rollback >log 2>&1 || wrong "$(details)"
runs "One step back" v1
with_migration v9 'ALTER TABLE runs ADD first_new int' 'ALTER TABLE runs ADD second_new int'
release v9 >log 2>&1 || wrong "$(details)"
runs "The corrected change" v9
same "All of it is there" "$(columns)" 2
./manage.sh rollback >log 2>&1 || wrong "$(details)"
runs "The version before works with the new tables" v1

kill "$visitors"
visitors=""
same "Of $(wc -l <visits) visits, none failed" \
  "$(grep -vxE 'page 200|webhook 404' visits | sort | uniq -c)" ""

echo "A web app that answers everything with a mistake"
bring v10
instead web v10 'CMD ["node", "-e", "require(\"http\").createServer((_, answer) => answer.writeHead(500).end()).listen(3000)"]'
visit visits &
visitors=$!
release_fails "It" v10 "did not start. Version v1 runs again" v1
kill "$visitors"
visitors=""
same "Of $(wc -l <visits) visits, none came to it" \
  "$(grep -vxE 'page 200|webhook 404' visits | sort | uniq -c)" ""

echo "A web app that hangs, beside one that works"
hanging=$(docker inspect --format '{{.State.Pid}}' "$(cat caddy/web-1)")
sudo kill -STOP "$hanging"
# Caddy asks every 2 seconds, waits for 3, and believes the second time.
sleep 12
same "Of 40 visits, all go to the other one" \
  "$(for _ in $(seq 40); do ask app.localhost /login --max-time 3; echo; done | sort | uniq -c | xargs)" "40 200"
sudo kill -CONT "$hanging"

echo "On a bad day"
docker ps --quiet --filter label=com.docker.compose.service=web | xargs docker stop >/dev/null
./manage.sh restart >log 2>&1 || wrong "$(details)"
runs "Both web apps, after somebody stopped them" v1
bring v11
instead web v11 'CMD ["node", "-e", "process.exit(1)"]'
# The old version cannot come back either.
instead worker v1 'CMD ["node", "-e", "process.exit(1)"]'
release v11 >log 2>&1 && wrong "A web app that ends at once was accepted"
says "version v1 did not start again" "$(cat log)"
ok "It says so when going back fails too"
same "It does not say that all is well" "$(grep -c "runs again" log || true)" 0
docker tag z8x-test/worker z8x-worker:v1
./manage.sh restart >log 2>&1 || wrong "$(details)"
runs "After that, a restart mends it" v1

worker=$(docker ps --quiet --filter label=com.docker.compose.service=worker)
# As the server does when the worker takes too much memory.
sudo kill -9 "$(docker inspect --format '{{.State.Pid}}' "$worker")"
same "Without the worker, the website answers" "$(ask app.localhost /login)" 200
for _ in $(seq 30); do
  [ "$(docker inspect --format '{{.RestartCount}} {{.State.Status}}' "$worker")" != "1 running" ] || break
  sleep 1
done
runs "The worker comes back by itself" v1

# As a deploy leaves it that was cut off while it exchanged the worker.
docker stop --timeout 1 z8x-worker-1 >/dev/null
docker create --name cut-off_z8x-worker-1 --label com.docker.compose.project=z8x \
  --label com.docker.compose.service=worker --label com.docker.compose.oneoff=False \
  --label com.docker.compose.container-number=1 --label com.docker.compose.config-hash=none \
  z8x-worker:v1 >/dev/null
./manage.sh restart >log 2>&1 || wrong "$(details)"
runs "After a deploy that was cut off too" v1

echo "The key for saved logins"
key_name() { grep ^LOGIN_LOCKING_KEY settings.env | cut -d "'" -f 2 | base64 -d | sha256sum | cut -c 1-16; }
query z8x "WITH place AS (INSERT INTO workspaces (name) VALUES ('Test') RETURNING id)
  INSERT INTO connections (workspace_id, app, name, encrypted_data, locked_key, master_key_version)
  SELECT id, 'google', 'One', '', '', 'pair:$(key_name)' FROM place" >/dev/null
./manage.sh restart >log 2>&1 || wrong "$(details)"
ok "The same key goes on"
cp settings.env right.env
mkdir -p other/versions
cp -R versions/v1 other/versions/
other/versions/v1/manage.sh settings >/dev/null
for name in LOGIN_LOCKING_KEY LOGIN_OPENING_KEY; do
  fill "$name" "$(grep "^$name=" other/settings.env | cut -d "'" -f 2)"
done
./manage.sh restart >log 2>&1 && wrong "It started with a key that opens no saved login"
says "The saved logins need another key" "$(cat log)"
bring v13
release_fails "Another key" v13 "The saved logins need another key" v1
fill LOGINS_ARE_LOST yes
./manage.sh restart >log 2>&1 || wrong "$(details)"
ok "It goes on when somebody says that the logins are lost"
mv right.env settings.env

echo "What everybody can read on GitHub"
bring v12
instead worker v12 'CMD ["node", "-e", "console.log(\"secret-host.example.com\"); process.exit(1)"]'
release_fails "A worker that writes a name" v12 "did not start. Version v1 runs again" v1
says secret-host "$(details 300)"
same "GitHub does not show it, nor the database" "$(grep -cE "secret-host|15433|$HOST|postgres" log || true)" 0

echo "Plans and payments"
query z8x "INSERT INTO users (id, name, email, updated_at) VALUES ('one', 'One', 'one@example.com', now())" >/dev/null
query z8x "WITH workshop AS (INSERT INTO workspaces (name) VALUES ('Workshop') RETURNING id)
  INSERT INTO members (workspace_id, user_id) SELECT id, 'one' FROM workshop" >/dev/null
printf '%s\n' one@ 1 basic 2099-01-31 yes | ./manage.sh plan:set >log 2>&1 || wrong "$(cat log)"
says "Then: Basic, until 1 February 2099" "$(cat log)"
printf '%s\n' one@ 1 basic 2000 1 UPI-1 "" yes | ./manage.sh payment:add >log 2>&1 || wrong "$(cat log)"
same "Both are saved" "$(query z8x "SELECT plan, paid_until > '2099-02-01', (SELECT count(*) FROM payments) FROM workspaces WHERE name = 'Workshop'")" "basic|t|1"

echo "Deleting a customer"
query z8x "INSERT INTO users (id, name, email, updated_at) VALUES ('two', 'Two', 'two@example.com', now())" >/dev/null
query z8x "WITH bakery AS (INSERT INTO workspaces (name) VALUES ('Bakery') RETURNING id)
  INSERT INTO members (workspace_id, user_id) SELECT id, 'two' FROM bakery" >/dev/null
printf '%s\n' two@ 1 two@example.com | ./manage.sh customer:delete >log 2>&1 || wrong "$(cat log)"
says "Its id was" "$(cat log)"
same "Only the others are left" "$(query z8x "SELECT (SELECT string_agg(name, ',' ORDER BY name) FROM workspaces), (SELECT string_agg(id, ',') FROM users)")" "Test,Workshop|one"

echo "Backups"
fill BACKUP_BUCKET backups
says "There is no backup yet" "$(./manage.sh status)"
./manage.sh backup now >log 2>&1 || wrong "$(cat log)"
says "It holds 1 people" "$(cat log)"
ok "A backup is made and tried"
says "The last backup is .*, 0 hours old" "$(./manage.sh status)"
ok "The status tells how old it is"
# It takes that host some seconds to write a file to its disk.
same "The other company cannot read it" "$(docker exec z8x-test-s3 sh -c '
  for _ in $(seq 30); do ls /s3/backups/database/*.dump* >/dev/null 2>&1 && break; sleep 1; done
  head -c 6 /s3/backups/database/*.dump*')" RCLONE
name=$(./manage.sh backup list 2>/dev/null | grep -o '[^ ]*\.dump')
[ -n "$name" ] || wrong "No backup is listed"
./manage.sh backup restore "$name" >log 2>&1 && wrong "It wrote over a database"
says "not empty" "$(cat log)"
ok "It does not write over a database"

echo "The same backup on a new server"
old=$PWD
remove_server
for program in "${PROGRAMS[@]}"; do
  docker images "z8x-$program" --format '{{.Repository}}:{{.Tag}}' | grep -E ':(setup|v[0-9]+)$' |
    xargs --no-run-if-empty docker rmi >/dev/null
done
new_server "$folder/new-server"
cp "$old/settings.env" "$old/database-ca.crt" .
query z8x "CREATE DATABASE empty" >/dev/null
fill DATABASE_URL "postgresql://postgres:secret@$HOST:15433/empty"
same "It is listed before the first deploy" "$(./manage.sh backup list 2>/dev/null | grep -o '[^ ]*\.dump')" "$name"
./manage.sh backup restore "$name" >log 2>&1 || wrong "$(cat log)"
tables="SELECT string_agg(relname, ',' ORDER BY relname) FROM pg_class WHERE relkind IN ('r', 'i') AND relnamespace = 'public'::regnamespace"
same "All tables and indexes come back" "$(query empty "$tables")" "$(query z8x "$tables")"
trust_caddy
bring v1
release v1 >log 2>&1 || wrong "$(details)"
runs "The first deploy there" v1
same "It has the people of before" "$(query empty 'SELECT email FROM users')" one@example.com

echo "All is well"
