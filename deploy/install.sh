#!/usr/bin/env bash
set -euo pipefail
umask 077
fail() { echo "$*" >&2; exit 1; }
[[ $EUID == 0 && $(uname -m) == x86_64 ]] || fail 'Cần quyền root trên Linux x86_64.'
for tool in docker ip curl gpg openssl tar sha256sum ss awk cmp gzip; do
  command -v "$tool" >/dev/null || fail "Thiếu $tool"
done
docker compose version >/dev/null
[[ $(docker info --format '{{.OSType}}') == linux ]] || fail 'Cần Docker Linux.'
bundle=$(realpath "${1:?Cần đường dẫn gói Fleet}")
here=$(cd "$(dirname "$0")" && pwd)
base=/opt/fleet-transfer
[[ -f $bundle && ! -e $base && ! -e /opt/fleet ]] || fail 'Thiếu gói hoặc đã có Fleet. Dừng để bảo vệ dữ liệu.'
[[ -z $(ss -H -ltn 'sport = :3120') ]] || fail 'Cổng 3120 đang dùng.'
volumes=$(docker volume ls -q)
if grep -Eq '^(fleet_primary_db|fleet-transfer_)' <<<"$volumes"; then fail 'Volume Fleet đã tồn tại.'; fi
[[ -z $(docker ps -aq --filter label=com.docker.compose.project=fleet-transfer) ]] || fail 'Đã có container Fleet.'
host=${2:-$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<NF;i++)if($i=="src")print $(i+1)}')}
ip -o -4 addr show scope global | awk '{split($4,a,"/");print a[1]}' | grep -Fxq -- "$host" || fail 'Hãy truyền IPv4 nội bộ của máy sau tên gói.'
stage=$(mktemp -d /opt/.fleet-transfer.XXXXXXXX)
trap 'if [[ -n ${stage:-} && $stage == /opt/.fleet-transfer.* ]]; then rm -rf -- "$stage"; fi' EXIT
echo 'Nhập mật khẩu gói bàn giao khi GPG yêu cầu.'
read -rsp 'Mật khẩu: ' key </dev/tty
gpg --batch --pinentry-mode loopback --passphrase-fd 0 --decrypt --output "$stage/package.tar" "$bundle" <<<"$key"
unset key
echo
tar -xf "$stage/package.tar" -C "$stage" --no-same-owner
rm "$stage/package.tar"
cd "$stage"
sha256sum -c --quiet SHA256SUMS
cmp "$here/compose.yaml" compose.yaml
cmp "$here/install.sh" install.sh
mapfile -t ids <images.txt
[[ ${#ids[@]} == 3 ]] || fail 'Thiếu image.'
for id in "${ids[@]}"; do [[ $id =~ ^sha256:[0-9a-f]{64}$ ]] || fail 'Sai mã image.'; done
for k in BASE_URL USER_ID APP_KEY APP_SECRET POLL_INTERVAL_MS; do
  grep -Eq "^TRACKSOLID_$k=.+" gps.env || fail "Thiếu GPS $k"
done
grep -Eq '^TRACKSOLID_USER_PWD_MD5=[a-fA-F0-9]{32}$' gps.env || fail 'Thiếu thông tin GPS.'
unset HOST_IP ROOT_PASS DB_PASS JWT_SECRET API_IMAGE WEB_IMAGE DB_IMAGE GPS_HISTORY_PURGE_AFTER_TWO_MONTHS COMPOSE_FILE COMPOSE_PROJECT_NAME
{
  echo "HOST_IP=$host"
  for key in DB_PASS ROOT_PASS JWT_SECRET; do echo "$key=$(openssl rand -hex 32)"; done
  cat policy.env
  echo "API_IMAGE=fleet-transfer-api:${ids[0]#sha256:}"
  echo "WEB_IMAGE=fleet-transfer-web:${ids[1]#sha256:}"
  echo "DB_IMAGE=fleet-transfer-db:${ids[2]#sha256:}"
} >.env
dc() { docker compose -p fleet-transfer --env-file .env -f compose.yaml "$@"; }
dc config -q
docker image load -i images.tar.gz
names=(api web db)
for i in 0 1 2; do
  docker image tag "${ids[i]}" "fleet-transfer-${names[i]}:${ids[i]#sha256:}"
done
cd /opt
mv -T "$stage" "$base"
stage=''
cd "$base"
dc up -d --pull never --wait --wait-timeout 210 db
sql() { dc exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mariadb --binary-mode --max-allowed-packet=128M -uroot -N -B fleet'; }
[[ $(echo 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE();' | sql) == 0 ]] || fail 'DB đích có dữ liệu.'
gzip -dc fleet.sql.gz | sql
sql <checks.sql >actual.tsv
cmp expected.tsv actual.tsv || fail 'Số dòng không khớp. Chưa khởi động API.'
dc up -d --pull never api web
dc exec -T api node -e 'for(const k of ["USER_ID","APP_KEY","APP_SECRET","USER_PWD_MD5","BASE_URL","POLL_INTERVAL_MS"]) if(!process.env["TRACKSOLID_"+k])process.exit(1)'
url="https://$host:3120"
for i in {1..60}; do
  if dc cp web:/data/caddy/pki/authorities/local/root.crt ./fleet-ca.crt >/dev/null 2>&1 &&
     curl --noproxy '*' -fsS --cacert fleet-ca.crt "$url/fleet-web-version.json" | grep -Fq "$(cat version.txt)" &&
     [[ $(curl --noproxy '*' -s --cacert fleet-ca.crt -o /dev/null -w '%{http_code}' "$url/api/auth/profile") == 401 ]]; then
    echo "Fleet sẵn sàng tại $url. CA công khai ở $base/fleet-ca.crt"
    exit 0
  fi
  sleep 3
done
fail 'Kiểm tra HTTPS/API chưa đạt. Kiểm tra docker compose ps tại /opt/fleet-transfer.'
