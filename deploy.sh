#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
exec 9>.git/fleet.lock
flock -n 9
unset HOST_IP DB_PASS ROOT_PASS JWT_SECRET
compose() {
  docker compose -p fleet-public --env-file .fleet/server.env -f compose.fleet.yaml "$@"
}
mode=${1:---update}
if [[ $mode == --update ]]; then
  [[ -s .fleet/server.env ]] || { echo "Run bash deploy.sh --init first. For existing servers see DEPLOY_DOCKER.md." >&2; exit 1; }
  compose config --quiet
  compose build api web
  compose up -d --no-build
  exit
fi
[[ $mode == --init || $mode == --resume ]] || { echo 'Use --init [IPv4], --resume or --update' >&2; exit 1; }
shift
umask 077
if [[ $mode == --init ]]; then
  ip=${1:-127.0.0.1}
  [[ $ip =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ && $ip != 0.0.0.0 ]] || { echo 'Specify a local IPv4 address.' >&2; exit 1; }
  for tool in docker openssl curl; do command -v "$tool" >/dev/null; done
  docker compose version
  docker info >/dev/null
  [[ ! -e .fleet ]] || { echo '.fleet exists. See DEPLOY_DOCKER.md for restart instructions.' >&2; exit 1; }
  volumes=$(docker volume ls -q)
  if grep -qE '^fleet-public_(db|runtime|uploads|tls)$' <<<"$volumes"; then
    echo 'Existing Fleet volumes found. Install on a clean host.' >&2
    exit 1
  fi
  mkdir .fleet
  mkdir .fleet/{config,driver,references,login,guide}
  cp deploy/integrations.env.example .fleet/integrations.env
  cp deploy/login-accounts.example.json .fleet/login/login-accounts.json
  {
    echo "HOST_IP=$ip"
    for key in DB_PASS ROOT_PASS JWT_SECRET; do
      value=$(openssl rand -hex 32)
      echo "$key=$value"
    done
  } > .fleet/server.env
  openssl rand -hex 20 > .fleet/admin-password
else
  [[ -s .fleet/server.env && -s .fleet/admin-password ]] || exit 1
  ip=$(sed -n 's/^HOST_IP=//p' .fleet/server.env)
fi
compose config --quiet
compose build api web
compose up -d --wait db
database() {
  compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mariadb --default-character-set=utf8mb4 -ufleet -NB fleet'
}
existing=$(database <<< 'SHOW TABLES;')
[[ -z $existing ]] || { echo 'Database already contains tables. Stopping.' >&2; exit 1; }
database < deploy/schema.sql
compose run --rm -T --no-deps api node bootstrap-fleet.cjs < .fleet/admin-password
compose up -d api web
for i in {1..60}; do
  if compose exec -T web cat /data/caddy/pki/authorities/local/root.crt > .fleet/root.crt 2>/dev/null &&
     curl --cacert .fleet/root.crt -fsS --max-time 5 "https://$ip:3120/fleet-web-version.json" >/dev/null 2>&1 &&
     compose exec -T api node -e "fetch('http://127.0.0.1:3001/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>process.exit(r.status===400?0:1)).catch(()=>process.exit(1))"; then
    break
  fi
  sleep 2
done
url="https://$ip:3120"
printf '{"username":"admin","password":"%s"}' "$(<.fleet/admin-password)" |
  curl --cacert .fleet/root.crt -fsS --max-time 20 -H 'Content-Type: application/json' \
    -H "Origin: $url" --data-binary @- "$url/api/auth/login" |
  grep '"accessToken"' >/dev/null || { echo 'Login check failed. See DEPLOY_DOCKER.md.' >&2; exit 1; }
echo "Fleet ready at $url — admin / see .fleet/admin-password"
echo 'CA certificate: .fleet/root.crt'
