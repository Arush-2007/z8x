#!/bin/bash
# settings         makes settings.env, with new secrets
# release <v>      starts version <v>, whose images are on this server already
# restart          starts the version of now again, after a change in settings.env
# rollback         goes back to the version before
# status           what runs, and whether all is well
# logs [program]   the latest lines of web, worker, caddy or backup
# backup <...>     now, list, or restore <name>: see backup/backup.sh
set -euo pipefail
cd "$(dirname "$0")"

# On a server the files belong to `deploy`, also when root runs this.
owner=$(stat -c %U .)
if [ "$(id -u)" = 0 ] && [ "$owner" != root ]; then
  exec sudo --set-home --user "$owner" ./manage.sh "$@"
fi

PROGRAMS=(web worker migrate backup)
VERSIONS_KEPT=3

say() { echo "== $*"; }
fail() {
  echo "$*" >&2
  exit 1
}

with_version() { # <version> <docker compose arguments...>
  VERSION=$1 docker compose --env-file settings.env "${@:2}"
}

setting() { # <name>
  (
    # shellcheck source=/dev/null
    source ./settings.env
    echo "${!1:-}"
  )
}

settings() {
  [ ! -e settings.env ] || fail "settings.env is there already, so nothing was changed"
  (
    umask 077
    sed -e "s/^\(WEBHOOK_SECRET_KEY\)=.*/\1='$(openssl rand -hex 32)'/" \
      -e "s/^\(BETTER_AUTH_SECRET\)=.*/\1='$(openssl rand -hex 32)'/" \
      settings.example >settings.env
  )
  echo "Now fill in settings.env, and save the certificate of the database in database-ca.crt"
}

check_settings() { # <version>
  [ -e settings.env ] || fail "settings.env is missing. Run: ./manage.sh settings"
  [ -s database-ca.crt ] || fail "database-ca.crt is missing. The host of the database gives it"
  # The programs in the containers are not root, and the file holds no secret.
  chmod a+r database-ca.crt 2>/dev/null || true
  case "$(setting DATABASE_URL)" in
  *\?*) fail "DATABASE_URL must end with the name of the database. Remove everything from the ? on" ;;
  esac
  for program in "${PROGRAMS[@]}"; do
    docker image inspect "z8x-$program:$1" >/dev/null 2>&1 ||
      fail "The image z8x-$program:$1 is not on this server"
  done
  with_version "$1" config --quiet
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

# The new web app answers before the old one stops, so visitors notice nothing.
start_web() { # <version>
  local old new
  mapfile -t old < <(with_version "$1" ps --quiet web)
  with_version "$1" up --detach --no-deps --no-recreate \
    --scale "web=$((${#old[@]} + 1))" web || return 1
  new=$(with_version "$1" ps --quiet web | grep -vxF "$(printf '%s\n' "${old[@]:-none}")")
  if ! wait_until 90 is_decided "$new" || ! is_healthy "$new"; then
    docker logs --tail 30 "$new" >&2
    docker rm --force "$new" >/dev/null
    return 1
  fi
  if [ ${#old[@]} -gt 0 ]; then
    # Caddy looks for the web apps every second.
    sleep 2
    docker stop "${old[@]}" >/dev/null
    docker rm "${old[@]}" >/dev/null
  fi
}

start_worker() { # <version>
  local worker
  with_version "$1" up --detach --no-deps worker || return 1
  worker=$(with_version "$1" ps --quiet worker)
  sleep 5
  if has_ended "$worker"; then
    docker logs --tail 30 "$worker" >&2
    return 1
  fi
}

start() { # <version>
  say "Checking the database and the buckets"
  with_version "$1" run --rm backup check || return 1
  say "Updating the tables"
  with_version "$1" run --rm migrate || return 1
  say "Starting the web app"
  start_web "$1" || return 1
  say "Starting the worker"
  start_worker "$1" || return 1
  say "Starting the rest"
  with_version "$1" up --detach --no-deps caddy backup || return 1
  with_version "$1" exec -T caddy caddy reload --config /etc/caddy/Caddyfile 2>/dev/null || return 1
  # The first time, Caddy still has to get its certificates.
  wait_until 120 is_well || {
    health >&2 || true
    return 1
  }
}

release() { # <version>
  local version=$1 before
  before=$(cat current 2>/dev/null || true)
  check_settings "$version"
  if start "$version"; then
    if [ "$before" != "$version" ]; then
      [ -z "$before" ] || echo "$before" >previous
      echo "$version" >current
    fi
    remove_old_images
    say "Version $version runs"
    return
  fi
  if [ -n "$before" ] && [ "$before" != "$version" ]; then
    say "Version $version did not start. Going back to $before"
    # The tables stay as they are: a change only adds, so the old version works.
    start_web "$before" && start_worker "$before" &&
      with_version "$before" up --detach --no-deps caddy backup
    fail "Version $version did not start. Version $before runs again"
  fi
  fail "Version $version did not start"
}

remove_old_images() {
  local kept program tag
  kept=$({
    cat current previous 2>/dev/null
    docker images z8x-web --format '{{.Tag}}'
  } | awk '!seen[$0]++' | head -n $VERSIONS_KEPT)
  for program in "${PROGRAMS[@]}"; do
    for tag in $(docker images "z8x-$program" --format '{{.Tag}}'); do
      grep -qxF "$tag" <<<"$kept" || docker rmi "z8x-$program:$tag" >/dev/null || true
    done
  done
}

current() { cat current 2>/dev/null || fail "No version runs yet"; }

# Two deploys at the same time would stop each other's programs.
only_one() {
  exec 9>.lock
  flock --nonblock 9 || fail "Another deploy is running"
}

case "${1:-}" in
settings) settings ;;
release)
  only_one
  release "${2:?Which version?}"
  ;;
restart)
  only_one
  release "$(current)"
  ;;
rollback)
  only_one
  [ -e previous ] || fail "There is no version before this one"
  release "$(cat previous)"
  ;;
status)
  version=$(current)
  echo "Version $version"
  with_version "$version" ps
  health
  echo
  ;;
logs) with_version "$(current)" logs --tail 200 "${@:2}" ;;
backup) with_version "$(current)" run --rm backup "${@:2}" ;;
*)
  sed -n '2,8s/^# //p' "$0"
  exit 2
  ;;
esac
