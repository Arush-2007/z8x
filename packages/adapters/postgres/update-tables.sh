#!/bin/sh
# Updates the tables of the server, in the image that the Dockerfile here makes.
# A change that fails leaves nothing behind, and the next version tries again.
set -eu
migrations=postgres/migrations

# Prisma sends the statements of a migration one by one, and what came before a
# mistake would stay. As one transaction, all of it happens or nothing.
for file in "$migrations"/*/migration.sql; do
  {
    echo "BEGIN;"
    cat "$file"
    printf '\nCOMMIT;\n'
  } >/tmp/one.sql
  cat /tmp/one.sql >"$file"
done

# So one that failed before left nothing, and only its mark stops the next try.
npx prisma db execute --stdin <<'SQL'
DO $$ BEGIN
  IF to_regclass('_prisma_migrations') IS NOT NULL THEN
    UPDATE _prisma_migrations SET rolled_back_at = now()
    WHERE finished_at IS NULL AND rolled_back_at IS NULL;
  END IF;
END $$;
SQL

if npx prisma migrate deploy >/tmp/log 2>&1; then
  cat /tmp/log
  exit
fi
cat /tmp/log
# In a transaction, Prisma names the migration but not what is wrong with it.
name=$(sed -n 's/^Applying migration .\(.*\).$/\1/p' /tmp/log | tail -n 1)
if [ -n "$name" ]; then
  echo "What is wrong with $name:"
  sed '$s/COMMIT/ROLLBACK/' "$migrations/$name/migration.sql" | npx prisma db execute --stdin || true
fi
exit 1
