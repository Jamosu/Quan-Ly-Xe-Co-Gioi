#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
exec 9>.git/fleet.lock
flock -n 9
git pull --ff-only
docker compose build api web
docker compose up -d --wait db
if [[ ${1:-} == --init ]]; then
  tables=$(docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -ufleet -N fleet -e "SHOW TABLES"')
  [[ -z "$tables" ]] || { echo "Database already initialized"; exit 1; }
  docker compose run --rm api npx prisma db push --skip-generate
fi
docker compose up -d --no-build
docker compose restart web
