#!/bin/sh
# nightly          makes a backup every night at 02:00 in India
# now              makes one now
# list             shows the ones that are kept
# restore <name>   puts one into the empty database of DATABASE_URL
# check            asks whether the database and both buckets can be used
set -eu
umask 077

DAYS_KEPT=14
AT="20:30" # UTC

export RCLONE_CONFIG=/dev/null RCLONE_RETRIES=5
for name in FILES BACKUP; do
  region="" endpoint="" id="" secret=""
  eval "region=\$${name}_REGION endpoint=\$${name}_ENDPOINT id=\$${name}_KEY_ID secret=\$${name}_SECRET_KEY"
  export "RCLONE_CONFIG_${name}_TYPE=s3" \
    "RCLONE_CONFIG_${name}_PROVIDER=$([ -z "$endpoint" ] && echo AWS || echo Other)" \
    "RCLONE_CONFIG_${name}_REGION=$region" \
    "RCLONE_CONFIG_${name}_ENDPOINT=$endpoint" \
    "RCLONE_CONFIG_${name}_ACCESS_KEY_ID=$id" \
    "RCLONE_CONFIG_${name}_SECRET_ACCESS_KEY=$secret" \
    "RCLONE_CONFIG_${name}_ENV_AUTH=$([ -z "$id" ] && echo true || echo false)" \
    "RCLONE_CONFIG_${name}_NO_CHECK_BUCKET=true"
done
BACKUPS="BACKUP:$BACKUP_BUCKET/database"

work=$(mktemp -d)
clean() {
  [ ! -f "$work/data/postmaster.pid" ] ||
    pg_ctl -D "$work/data" -m immediate stop >/dev/null || true
  rm -rf "${work:?}"
}
trap clean EXIT
trap 'exit 1' INT TERM

restore_into() { # <address> <file>
  pg_restore --no-owner --no-privileges --exit-on-error --single-transaction \
    --dbname "$1" "$2"
}

# Puts the copy into a database that exists only for this, and counts what is in it.
# A copy that cannot be read back is not kept.
try_out() { # <file>
  initdb -D "$work/data" -U postgres --auth trust >/dev/null
  pg_ctl -D "$work/data" -w -l "$work/log" \
    -o "-k $work -c listen_addresses=''" start >/dev/null
  restore_into "host=$work user=postgres dbname=postgres" "$1"
  psql -h "$work" -U postgres -tA -v ON_ERROR_STOP=1 -c "
    SELECT format('It holds %s people, %s workflows and %s runs',
      (SELECT count(*) FROM users), (SELECT count(*) FROM workflows),
      (SELECT count(*) FROM runs))"
  pg_ctl -D "$work/data" -m immediate stop >/dev/null
}

now() {
  name="$(date -u +%Y-%m-%dT%H%M%SZ).dump"
  pg_dump --format custom --file "$work/$name" "$DATABASE_URL"
  try_out "$work/$name"
  rclone copyto "$work/$name" "$BACKUPS/$name"
  size=$(stat -c %s "$work/$name")
  arrived=$(rclone size --json "$BACKUPS/$name" | sed 's/.*"bytes":\([0-9]*\).*/\1/')
  [ "$arrived" = "$size" ] || {
    echo "The backup did not arrive whole" >&2
    exit 1
  }
  # Only after a good one. If backups begin to fail, the last good ones stay.
  rclone delete --min-age "${DAYS_KEPT}d" "$BACKUPS"
  [ -z "$BACKUP_PING_URL" ] ||
    wget -q -T 20 -O /dev/null "$BACKUP_PING_URL" ||
    echo "Could not reach BACKUP_PING_URL" >&2
  echo "Backup $name is saved ($size bytes)"
}

# Ends at once when Docker stops it, which a plain `sleep` does not.
wait_for() { # <seconds>
  sleep "$1" &
  wait $!
}

nightly() {
  while true; do
    seconds=$(($(date -u -d "$AT" +%s) - $(date -u +%s)))
    [ "$seconds" -gt 0 ] || seconds=$((seconds + 86400))
    wait_for "$seconds"
    tries=1
    # A program of its own, because `set -e` does not count inside a condition.
    until backup now; do
      [ "$tries" -lt 6 ] || break
      tries=$((tries + 1))
      echo "The backup failed. It is tried again in 15 minutes" >&2
      wait_for 900
    done
  done
}

restore() { # <name>
  tables=$(psql "$DATABASE_URL" -tA -c \
    "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
  [ "$tables" = 0 ] || {
    echo "This database is not empty, so nothing was changed" >&2
    exit 1
  }
  rclone copyto "$BACKUPS/$1" "$work/restore.dump"
  restore_into "$DATABASE_URL" "$work/restore.dump"
  echo "$1 is back"
}

try_bucket() { # <what for> <place>
  echo "It works" >"$work/try"
  if rclone copyto "$work/try" "$2/try-$$" &&
    rclone cat "$2/try-$$" >/dev/null &&
    rclone deletefile "$2/try-$$"; then
    echo "The bucket for $1 works"
  else
    echo "The bucket for $1 does not work. Check its settings" >&2
    exit 1
  fi
}

check() {
  psql "$DATABASE_URL" -tA -c "SELECT 'The database works'" || {
    echo "The database does not work. Check DATABASE_URL and database-ca.crt" >&2
    exit 1
  }
  try_bucket files "FILES:$FILES_BUCKET"
  try_bucket backups "BACKUP:$BACKUP_BUCKET"
}

case "${1:-}" in
nightly | now | check) "$1" ;;
list) rclone lsl "$BACKUPS" ;;
restore) restore "${2:?Which one? \`list\` shows them}" ;;
*)
  sed -n '2,6s/^# //p' "$0"
  exit 2
  ;;
esac
