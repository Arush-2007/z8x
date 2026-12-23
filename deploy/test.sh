#!/bin/bash
# Tries everything in this folder on one computer: a database that wants a checked
# certificate, two buckets, deploys while visitors come, versions that do not
# start, and a backup that is put back. It needs the four images with the tag
# `test`, as the `deploy` job in ci.yml builds them, and ports 80 and 443.
set -euo pipefail
cd "$(dirname "$0")"

# Containers reach the computer at this address.
HOST=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}')
folder=$(mktemp -d)
visitors=""
stop() {
  [ -z "$visitors" ] || kill "$visitors" 2>/dev/null || true
  VERSION=one docker compose --project-directory "$folder" --env-file "$folder/settings.env" \
    down --volumes --timeout 1 >/dev/null 2>&1 || true
  sudo ip netns delete z8x-visitors 2>/dev/null || true
  docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^z8x-(web|worker|migrate|backup):(one|two|three)$|^z8x-test/' |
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

cp -R compose.yaml manage.sh settings.example caddy "$folder"
cd "$folder"

echo "A host for the database and the files"
mkdir tls
(
  cd tls
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout ca.key -out ca.crt -subj /CN=test
  openssl req -newkey rsa:2048 -nodes -keyout db.key -out db.csr -subj /CN=db
  openssl x509 -req -in db.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 2 \
    -extfile <(echo "subjectAltName=IP:$HOST") -out db.crt
) 2>/dev/null
chmod -R a+rX . tls
# As few connections as the smallest databases of a host allow.
docker run --detach --name z8x-test-db --publish "$HOST:15433:5432" \
  --volume "$folder/tls:/tls:ro" --env POSTGRES_PASSWORD=secret --env POSTGRES_DB=z8x \
  --entrypoint sh postgres:17-alpine -c '
    install -o postgres -m 600 /tls/db.key /tmp/db.key
    exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tls/db.crt \
      -c ssl_key_file=/tmp/db.key -c max_connections=22 -c superuser_reserved_connections=3' >/dev/null
docker run --detach --name z8x-test-s3 --publish "$HOST:15434:8080" --entrypoint sh rclone/rclone:1 -c '
  mkdir -p /s3/files /s3/backups &&
  exec rclone serve s3 /s3 --addr :8080 --auth-key test-key-id,test-secret-key --vfs-cache-mode writes' >/dev/null

./manage.sh settings >/dev/null
fill() { sed -i "s|^$1=.*|$1='$2'|" settings.env; }
fill DOMAIN localhost
fill SIGN_UP_EMAILS '*'
fill DATABASE_URL "postgresql://postgres:secret@$HOST:15433/z8x"
fill RESEND_API_KEY unused
fill EMAIL_FROM hello@example.com
fill KMS_KEY_ARN arn:aws:kms:ap-south-1:111122223333:key/unused
for name in FILES BACKUP; do
  fill "${name}_REGION" here
  fill "${name}_ENDPOINT" "http://$HOST:15434"
  fill "${name}_KEY_ID" test-key-id
  fill "${name}_SECRET_KEY" test-secret-key
done
fill FILES_BUCKET files
fill BACKUP_BUCKET backups
same "settings.env is only for its owner" "$(stat -c %a settings.env)" 600

# A deploy removes the images of old versions, and must not remove these.
PROGRAMS=(web worker migrate backup)
for program in "${PROGRAMS[@]}"; do docker tag "z8x-$program:test" "z8x-test/$program"; done
bring() { # <version>
  for program in "${PROGRAMS[@]}"; do docker tag "z8x-test/$program" "z8x-$program:$1"; done
}
bring one

# For addresses at localhost, Caddy signs certificates itself. This makes its key
# before the first start, so that `manage.sh` can check them as it does on a server.
docker volume create z8x_caddy-data >/dev/null
docker run --rm --volume z8x_caddy-data:/data --volume "$folder:/out" --entrypoint sh caddy:2.11-alpine -c '
  caddy respond --listen :8099 >/dev/null 2>&1 &
  printf "{\n  local_certs\n  skip_install_trust\n}\nlocalhost {\n}\n" >/tmp/Caddyfile
  caddy run --config /tmp/Caddyfile --adapter caddyfile >/dev/null 2>&1 &
  root=/data/caddy/pki/authorities/local/root.crt
  for _ in $(seq 50); do [ -s "$root" ] && break; sleep 0.2; done
  sleep 1; install -m 644 "$root" /out/caddy-root.crt'
export CURL_CA_FILE=$folder/caddy-root.crt

echo "The first deploy"
./manage.sh release one >log 2>&1 && wrong "It started without the certificate of the database"
grep -q "database-ca.crt is missing" log || wrong "$(cat log)"
ok "It wants the certificate of the database"
# Of somebody else.
cp caddy-root.crt database-ca.crt
./manage.sh release one >log 2>&1 && wrong "It accepted a database with a wrong certificate"
grep -q "The database does not work" log || wrong "$(cat log)"
ok "It refuses a database with a wrong certificate"
cp tls/ca.crt database-ca.crt
./manage.sh release one >log 2>&1 || wrong "$(cat log)"
ok "The first version runs"

# Visitors come over a network, as on a server. For a request from the computer
# itself, Docker hides where it came from.
sudo ip netns add z8x-visitors
sudo ip link add z8x-visitors type veth peer name street netns z8x-visitors
sudo ip address add 10.99.0.1/24 dev z8x-visitors
sudo ip link set z8x-visitors up
sudo ip -n z8x-visitors link set street up
for n in 2 3; do sudo ip -n z8x-visitors address add "10.99.0.$n/24" dev street; done

ask() { # <host> <path> <curl arguments...>
  sudo ip netns exec z8x-visitors curl --silent --cacert "$CURL_CA_FILE" \
    --interface "${FROM:-10.99.0.2}" --resolve "$1:443:10.99.0.1" --max-time 30 \
    --output /dev/null --write-out '%{http_code}' "https://$1$2" "${@:3}"
}

echo "What can be reached"
same "The website answers" "$(ask app.localhost /login)" 200
same "hooks takes webhooks" "$(ask hooks.localhost /webhooks/none --data '{}')" 404
same "inbox has no website" "$(ask inbox.localhost /login)" 404
same "The domain itself leads to the app" "$(ask localhost /)" 302
same "Nobody signs in at hooks" "$(ask hooks.localhost /api/auth/sign-in/email --json '{}')" 404
same "Only Caddy has open ports" \
  "$(docker ps --filter label=com.docker.compose.project=z8x --format '{{.Names}} {{.Ports}}' | grep -c 0.0.0.0)" 1
same "The web app does not know the keys of the files" \
  "$(docker exec z8x-web-1 env | grep -cE 'FILES|BACKUP|RESEND' || true)" 0
same "The worker does not know the keys of the website" \
  "$(docker exec z8x-worker-1 env | grep -cE 'WEBHOOK_SECRET|BETTER_AUTH_SECRET|BACKUP' || true)" 0

echo "Signing in from one address"
sign_in() { # <made-up address>
  ask app.localhost /api/auth/sign-in/email --header 'Origin: https://app.localhost' \
    --header "X-Forwarded-For: $1" --header "X-Real-IP: $1" --header "Forwarded: for=$1" \
    --json "{\"email\":\"$1@example.com\",\"password\":\"not-the-password\"}"
}
answers=$(for n in 1 2 3 4 5; do printf '%s ' "$(sign_in "198.51.100.$n")"; done)
same "A made-up address gives no more tries" "$answers" "401 401 401 429 429 "
same "Another visitor can still try" "$(FROM=10.99.0.3 sign_in 198.51.100.9)" 401

echo "Deploys while visitors come"
(
  while true; do
    echo "page $(ask app.localhost /login)"
    echo "webhook $(ask hooks.localhost /webhooks/none --data '{}')"
  done >visits
) &
visitors=$!
release_fails() { # <version> <what>
  ! ./manage.sh release "$1" >log 2>&1 || wrong "$2 was accepted"
  grep -q "runs again" log || wrong "$(cat log)"
  same "$2: the old version runs again" "$(./manage.sh status | tail -1)" '{"ok":true,"problems":[]} 200'
}
bring two
./manage.sh release two >log 2>&1 || wrong "$(cat log)"
ok "A second version runs"
bring three
printf 'FROM z8x-test/web\nCMD ["node", "-e", "process.exit(1)"]' | docker build --quiet --tag z8x-web:three - >/dev/null
release_fails three "A web app that does not start"
bring three
printf 'FROM z8x-test/worker\nCMD ["node", "-e", "process.exit(1)"]' | docker build --quiet --tag z8x-worker:three - >/dev/null
release_fails three "A worker that does not start"
./manage.sh rollback >log 2>&1 || wrong "$(cat log)"
same "One step back" "$(cat current)" one
./manage.sh restart >log 2>&1 || wrong "$(cat log)"
ok "The same version starts again, for new settings"
kill "$visitors"
visitors=""
same "Of $(wc -l <visits) visits, none failed" \
  "$(grep -cvxE 'page 200|webhook 404' visits || true)" 0
same "One web app is left" "$(docker ps --quiet --filter label=com.docker.compose.service=web | wc -l)" 1

echo "Backups"
query() { docker exec z8x-test-db psql -U postgres -d "$1" -tAc "$2"; }
query z8x "INSERT INTO workers (id) SELECT gen_random_uuid()" >/dev/null 2>&1 || true
./manage.sh backup now >log 2>&1 || wrong "$(cat log)"
grep -q "It holds 0 people" log || wrong "$(cat log)"
ok "A backup is made and tried"
name=$(./manage.sh backup list 2>/dev/null | grep -o '[^ ]*\.dump')
[ -n "$name" ] || wrong "No backup is listed"
./manage.sh backup restore "$name" >log 2>&1 && wrong "It wrote over a database"
grep -q "not empty" log || wrong "$(cat log)"
ok "It does not write over a database"
query z8x "CREATE DATABASE empty" >/dev/null
fill DATABASE_URL "postgresql://postgres:secret@$HOST:15433/empty"
./manage.sh backup restore "$name" >log 2>&1 || wrong "$(cat log)"
tables="SELECT string_agg(relname, ',' ORDER BY relname) FROM pg_class WHERE relkind IN ('r', 'i') AND relnamespace = 'public'::regnamespace"
same "All tables and indexes come back" "$(query empty "$tables")" "$(query z8x "$tables")"

echo "All is well"
