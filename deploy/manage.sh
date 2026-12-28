#!/bin/bash
# settings         makes settings.env, with new secrets
# release <v>      starts version <v>, whose images and files are on this server already
# restart          starts the version of now again, after a change in settings.env
# rollback         goes back to the version before
# status           what runs, whether all is well, and the last backup
# logs [program]   the latest lines of web, worker, caddy or backup
# plan:set         sets a customer's plan and its last day
# payment:add      enters a payment that a customer made
# customer:delete  deletes a customer for good, with everything they saved
# backup <...>     now, list, or restore <name>: see backup/backup.sh
set -euo pipefail

# Each version has a folder: <the server's folder>/versions/<version>. `current`
# and `previous` lead to two of them, and `manage.sh` to the script of `current`.
# So the files of a version that does not start never take the place of others.
script=$(readlink -f "$0")
cd "$(dirname "$script")/../.."
[ "$(basename "$(dirname "$(dirname "$script")")")" = versions ] || {
  echo "This runs on the server. deploy/README.md says how" >&2
  exit 1
}

# On a server the files belong to `deploy`, also when root runs this.
owner=$(stat -c %U .)
if [ "$(id -u)" = 0 ] && [ "$owner" != root ]; then
  exec sudo --set-home --user "$owner" "$script" "$@"
fi

PROGRAMS=(web worker migrate backup)
LOG=deploys.log

fail() {
  echo "$*" >&2
  exit 1
}

# A deploy tells its steps here and in the log, and everything else only in the log.
# GitHub shows the output of a deploy to everybody, and the programs write things
# that are nobody's business, such as the hosts that customers' workflows call.
only_steps_are_public() {
  [ ! -s $LOG ] || {
    tail -n 5000 $LOG >$LOG.new && mv $LOG.new $LOG
  }
  exec 3>&1 >>$LOG 2>&1
  echo "---- $(date -u +%FT%TZ) $*"
}
say() {
  echo "== $*"
  echo "== $*" >&3
}
give_up() {
  say "$*"
  echo "What happened is on the server, in $PWD/$LOG" >&3
  exit 1
}

with_version() { # <version> <docker compose arguments...>
  VERSION=$1 docker compose --project-directory . --file "versions/$1/compose.yaml" \
    --env-file settings.env "${@:2}"
}

setting() { # <name>
  (
    # shellcheck source=/dev/null
    source ./settings.env
    echo "${!1:-}"
  )
}

locking_half() { # <opening half>
  base64 -d <<<"$1" | openssl pkey -inform DER -pubout -outform DER | base64 -w 0
}

settings() {
  [ ! -e settings.env ] || fail "settings.env is there already, so nothing was changed"
  local opening locking
  opening=$(openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 2>/dev/null |
    openssl pkcs8 -topk8 -nocrypt -outform DER | base64 -w 0)
  locking=$(locking_half "$opening")
  (
    umask 077
    sed -e "s/^\(WEBHOOK_SECRET_KEY\)=.*/\1='$(openssl rand -hex 32)'/" \
      -e "s/^\(BETTER_AUTH_SECRET\)=.*/\1='$(openssl rand -hex 32)'/" \
      -e "s/^\(BACKUP_PASSWORD\)=.*/\1='$(openssl rand -hex 32)'/" \
      -e "s|^\(LOGIN_LOCKING_KEY\)=.*|\1='$locking'|" \
      -e "s|^\(LOGIN_OPENING_KEY\)=.*|\1='$opening'|" \
      "$(dirname "$script")/settings.example" >settings.env
  )
  echo "Now fill in settings.env, and save the certificate of the database in database-ca.crt"
}

wrong_settings() { # Says what is wrong, or nothing.
  if [ ! -e settings.env ]; then
    echo "settings.env is missing. Run: ./manage.sh settings"
  elif [ ! -s database-ca.crt ]; then
    echo "database-ca.crt is missing. The host of the database gives it"
  elif [[ "$(setting DATABASE_URL)" == *\?* ]]; then
    echo "DATABASE_URL must end with the name of the database. Remove everything from the ? on"
  elif [ "$(locking_half "$(setting LOGIN_OPENING_KEY)")" != "$(setting LOGIN_LOCKING_KEY)" ]; then
    # Logins would be saved that nobody can open.
    echo "LOGIN_LOCKING_KEY and LOGIN_OPENING_KEY are not halves of the same key"
  fi
  # The programs in the containers are not root, and the file holds no secret.
  chmod a+r database-ca.crt 2>/dev/null || true
}

wrong_version() { # <version>
  if [ ! -s "versions/$1/compose.yaml" ] || [ ! -s "versions/$1/caddy/Caddyfile" ]; then
    echo "The files of version $1 are not on this server"
    return
  fi
  local program
  for program in "${PROGRAMS[@]}"; do
    docker image inspect "z8x-$program:$1" >/dev/null 2>&1 ||
      echo "The image z8x-$program:$1 is not on this server"
  done
}

wait_until() { # <seconds> <command...>
  local end=$((SECONDS + $1))
  until "${@:2}"; do
    [ $SECONDS -lt $end ] || return 1
    sleep 1
  done
}

state() { docker inspect -f "{{$1}}" "$2"; } # <what> <container>
is_healthy() { [ "$(state .State.Health.Status "$1")" = healthy ]; }
# A program that cannot start ends at once, and Docker starts it again and again.
has_ended() { [ "$(state .State.Running "$1") $(state .RestartCount "$1")" != "true 0" ]; }
is_decided() { is_healthy "$1" || has_ended "$1"; }

# From this server, but through Caddy and with the real certificate.
health() {
  local host
  host=app.$(setting DOMAIN)
  curl --silent --show-error --max-time 10 --resolve "$host:443:127.0.0.1" \
    ${CURL_CA_FILE:+--cacert "$CURL_CA_FILE"} --write-out ' %{http_code}' "https://$host/health"
}
is_well() { [[ "$(health 2>/dev/null)" == *" 200" ]]; }

check() { # <version>
  say "Checking the settings, the database and the buckets"
  mkdir -p caddy
  with_version "$1" config --quiet &&
    with_version "$1" run --rm --no-deps --volume "./versions/$1/caddy:/new:ro" caddy \
      caddy validate --config /new/Caddyfile &&
    with_version "$1" run --rm backup check
}

# With another key, everything would start, and each run that needs a login would
# tell the customer to connect it again. The name is as in keys/key-pair.ts.
logins_fit() { # <version>
  local name
  [ "$(setting LOGINS_ARE_LOST)" != yes ] || return 0
  name=pair:$(setting LOGIN_LOCKING_KEY | base64 -d | sha256sum | cut -c 1-16)
  with_version "$1" run --rm backup logins-fit "$name"
}

update_tables() { # <version>
  say "Updating the tables"
  with_version "$1" run --rm migrate
}

# In one move, because Caddy reads the names for every visit. On a full disk `echo`
# fails and the old names stay, but `docker inspect` would say nothing.
send_visits_to() { # <web app> <web app>
  local n name
  for n in 1 2; do
    name=$(docker inspect --format '{{slice .Name 1}}' "${!n}") || return 1
    echo "$name" >"caddy/web-$n.new" || return 1
  done
  mv caddy/web-1.new caddy/web-1 && mv caddy/web-2.new caddy/web-2
}
are_healthy() { # <containers...>
  local container
  for container in "$@"; do
    wait_until 90 is_decided "$container" && is_healthy "$container" || return 1
  done
}

# Two new copies of the web app get the visits before the old ones stop, so visitors
# notice nothing. Both at once, because a page of one version asks for files that the
# other version does not have.
start_web() { # <version>
  say "Starting the web app"
  local old new
  # One that somebody stopped would only be started again, and taken for a new one.
  with_version "$1" rm --force web || return 1
  mapfile -t old < <(with_version "$1" ps --quiet web)
  with_version "$1" up --detach --no-deps --no-recreate \
    --scale "web=$((${#old[@]} + 2))" web || return 1
  mapfile -t new < <(with_version "$1" ps --all --quiet web |
    grep -vxF "$(printf '%s\n' "${old[@]:-none}")")
  [ ${#new[@]} = 2 ] || return 1
  if ! are_healthy "${new[@]}" || ! send_visits_to "${new[@]}"; then
    docker logs --tail 100 "${new[0]}"
    docker logs --tail 100 "${new[1]}"
    docker rm --force "${new[@]}"
    return 1
  fi
  if [ ${#old[@]} -gt 0 ]; then
    # For a visit that Caddy is just handing over. One that has begun is finished.
    sleep 2
    docker stop "${old[@]}" && docker rm "${old[@]}"
  fi
}

start_worker() { # <version>
  say "Starting the worker"
  local worker before
  # A deploy that was cut off can leave a stopped one behind, or a half-made one.
  with_version "$1" rm --force worker || return 1
  before=$(with_version "$1" run --rm -T backup time) || return 1
  with_version "$1" up --detach --no-deps --force-recreate worker || return 1
  worker=$(with_version "$1" ps --all --quiet worker)
  sleep 3
  # The address for the health check still counts the old one for two minutes.
  if has_ended "$worker" || ! with_version "$1" run --rm backup new-worker "$before" ||
    has_ended "$worker"; then
    docker logs --tail 100 "$worker"
    return 1
  fi
}

start_rest() { # <version>
  say "Starting the rest"
  # In one move, because Caddy may start at any moment and needs a whole file.
  cp "versions/$1/caddy/Caddyfile" caddy/Caddyfile.new &&
    mv caddy/Caddyfile.new caddy/Caddyfile &&
    with_version "$1" up --detach --no-deps caddy backup &&
    with_version "$1" exec -T caddy caddy reload --config /etc/caddy/Caddyfile || return 1
  say "Asking whether all is well"
  # The first time, Caddy still has to get its certificates.
  wait_until 120 is_well || {
    health || true
    return 1
  }
}

start() { # <version>
  start_web "$1" && start_worker "$1" && start_rest "$1"
}

name_of() { basename "$(readlink "$1" 2>/dev/null)" 2>/dev/null || true; } # <current or previous>
lead() {                                                                    # <name> <to>
  ln --symbolic --force --no-dereference "$2" "$1.new" && mv --no-target-directory "$1.new" "$1"
}

now_runs() { # <version>
  local before
  before=$(name_of current)
  if [ "$before" != "$1" ]; then
    [ -z "$before" ] || lead previous "versions/$before"
    lead current "versions/$1"
  fi
  lead manage.sh current/manage.sh
  remove_others
  say "Version $1 runs"
}

go_back() { # <from> <to>
  say "Version $1 did not start. Going back to $2"
  # The tables stay as they are: a change only adds, so the old version works.
  if start "$2"; then
    remove_others
    give_up "Version $1 did not start. Version $2 runs again"
  fi
  give_up "Version $1 did not start, and version $2 did not start again. Somebody has to look at the server now"
}

# All but the two that can run. What comes from a failed deploy goes too.
remove_others() {
  local kept program version
  kept=$(name_of current && name_of previous)
  for program in "${PROGRAMS[@]}"; do
    for version in $(docker images "z8x-$program" --format '{{.Tag}}'); do
      grep -qxF "$version" <<<"$kept" || docker rmi "z8x-$program:$version" || true
    done
  done
  for version in versions/*; do
    grep -qxF "$(basename "$version")" <<<"$kept" || rm -rf "${version:?}"
  done
}

release() { # <version>
  local version=$1 before wrong
  before=$(name_of current)
  wrong=$(wrong_settings && wrong_version "$version")
  [ -z "$wrong" ] || give_up "$wrong"
  # Until here nothing has changed, so there is nothing to go back from.
  check "$version" || give_up "The check of version $version found a mistake. Nothing was changed"
  logins_fit "$version" ||
    give_up "The saved logins need another key. Take LOGIN_LOCKING_KEY and LOGIN_OPENING_KEY from the settings.env that you saved in the password manager. Nothing was changed"
  if [ "$before" != "$version" ]; then
    update_tables "$version" ||
      give_up "The tables could not be updated for version $version, so it was not started"
  fi
  if start "$version"; then
    now_runs "$version"
  elif [ -n "$before" ] && [ "$before" != "$version" ]; then
    go_back "$version" "$before"
  else
    give_up "Version $version did not start. After a correction of settings.env, start it again"
  fi
}

# Without any check, and without the tables: it brings nothing new, and must work
# on a bad day too.
rollback() {
  local version before wrong
  before=$(name_of current)
  version=$(name_of previous)
  [ -n "$version" ] || give_up "There is no version before this one"
  wrong=$(wrong_settings && wrong_version "$version")
  [ -z "$wrong" ] || give_up "$wrong"
  if start "$version"; then now_runs "$version"; else go_back "$version" "$before"; fi
}

# Before the first deploy, a new server has only what `setup-server.sh` brought. A
# backup must go into the empty database then, so the program for it is made here.
version_for_backup() {
  local version
  version=$(name_of current)
  if [ -z "$version" ]; then
    version=$(basename "$(dirname "$script")")
    docker image inspect "z8x-backup:$version" >/dev/null 2>&1 ||
      docker build --quiet --tag "z8x-backup:$version" "versions/$version/backup" >/dev/null ||
      return 1
  fi
  echo "$version"
}

backup() { # <arguments of backup.sh...>
  local version wrong
  wrong=$(wrong_settings)
  [ -z "$wrong" ] || fail "$wrong"
  version=$(version_for_backup) || fail "The program for backups could not be made"
  with_version "$version" run --rm backup "$@"
  # The copy may be older than the version that will use it.
  if [ "$1" = restore ] && [ -n "$(name_of current)" ]; then
    with_version "$version" run --rm migrate
  fi
}

current() {
  local version
  version=$(name_of current)
  [ -n "$version" ] || fail "No version runs yet"
  echo "$version"
}

# Two deploys at the same time would stop each other's programs.
only_one() {
  exec 9>.lock
  flock --nonblock 9 || fail "Another deploy is running"
}

case "${1:-}" in
settings) settings ;;
release)
  version=${2:?Which version?}
  only_one
  only_steps_are_public "$@"
  release "$version"
  ;;
restart)
  version=$(current)
  only_one
  only_steps_are_public "$@"
  release "$version"
  ;;
rollback)
  only_one
  only_steps_are_public "$@"
  rollback
  ;;
status)
  version=$(current)
  echo "Version $version"
  with_version "$version" ps
  with_version "$version" run --rm backup latest || true
  health
  echo
  ;;
logs)
  version=$(current)
  with_version "$version" logs --tail 200 "${@:2}"
  ;;
plan:set | payment:add | customer:delete)
  version=$(current)
  with_version "$version" run --rm owner node --enable-source-maps "${1/:/-}.js"
  ;;
backup) backup "${@:2}" ;;
*)
  sed -n '2,11s/^# //p' "$script"
  exit 2
  ;;
esac
