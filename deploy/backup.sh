#!/usr/bin/env bash
set -euo pipefail
umask 077
export LC_ALL=C DOCKER_HOST=unix:///var/run/docker.sock
unset DOCKER_CONTEXT COMPOSE_PROJECT_NAME CURVE_IMAGE CURVE_HOST_PORT CURVE_DB_PATH

project=/opt/curve
backup_directory=$project/backups
reserve_kib=$((512 * 1024))
compose=(docker compose -p curve-production --project-directory "$project"
  --env-file "$project/release.env" -f "$project/compose.production.yaml")

error() {
  printf '%s\n' "$*" >&2
  exit 1
}

require_free_space() {
  local location=$1 available=$2 required=$3
  [[ $available =~ ^[0-9]+$ ]] || error "无法读取 $location 的剩余磁盘空间"
  (( available >= required )) || error "$location 可用 ${available} KiB，Curve 备份至少需要 ${required} KiB"
}

host_free_space() {
  df -k --output=avail -- "$backup_directory" | awk 'NR == 2 {print $1}'
}

[[ ! -L $backup_directory ]] || error "拒绝使用符号链接作为备份目录：$backup_directory"
install -d -m 0700 -- "$backup_directory"
exec 9>"$backup_directory/.backup.lock"
if ! flock -n 9; then
  printf '%s\n' '已有 Curve 备份任务运行，本次跳过。'
  exit 0
fi

source_bytes=$("${compose[@]}" exec -T web sh -eu -c '
  case "$CURVE_DB_PATH" in /app-data/*) ;; *) exit 1 ;; esac
  size=$(stat -c %s -- "$CURVE_DB_PATH")
  wal=$(stat -c %s -- "$CURVE_DB_PATH-wal" 2>/dev/null || printf "0\n")
  printf "%s\n" "$((size + wal))"
')
[[ $source_bytes =~ ^[0-9]+$ ]] && (( source_bytes > 0 )) || error '无法读取 Curve 数据库大小'
volume_free=$("${compose[@]}" exec -T web df -k --output=avail -- /app-data | awk 'NR == 2 {print $1}')
required=$(( reserve_kib + 2 * ((source_bytes + 1023) / 1024) ))
require_free_space "$backup_directory" "$(host_free_space)" "$required"
require_free_space '/app-data' "$volume_free" "$required"

temporary=$(mktemp -- "$backup_directory/.curve-backup.XXXXXXXX")
name=curve-$(TZ=Asia/Shanghai date +%Y%m%dT%H%M%S%z)-${temporary##*.}.sqlite
staging=/app-data/backups/$name
destination=$backup_directory/$name
created=0
cleanup() {
  local status=$?
  trap - EXIT
  rm -f -- "$temporary" || printf '%s\n' '无法清理本次宿主机暂存文件。' >&2
  if (( created )); then
    "${compose[@]}" exec -T web rm -f -- "$staging" || printf '%s\n' '无法清理本次容器暂存文件。' >&2
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Docker exec runs inside the web container's cgroup. Deprioritize the backup there too.
"${compose[@]}" exec -T web nice -n 10 ionice -c 2 -n 7 npm run db:backup -- "$staging"
created=1
snapshot_bytes=$("${compose[@]}" exec -T web stat -c %s -- "$staging")
[[ $snapshot_bytes =~ ^[0-9]+$ ]] && (( snapshot_bytes > 0 )) || error '无法读取 Curve 备份文件大小'
require_free_space "$backup_directory" "$(host_free_space)" "$((reserve_kib + (snapshot_bytes + 1023) / 1024))"
expected=$("${compose[@]}" exec -T web sha256sum -- "$staging")
"${compose[@]}" cp "web:$staging" "$temporary"
chmod 0600 -- "$temporary"
actual=$(sha256sum -- "$temporary")
expected=${expected%% *}
actual=${actual%% *}
[[ $expected =~ ^[0-9a-f]{64}$ && $actual == "$expected" ]] || error 'Curve 备份的 SHA-256 校验失败'

# Both files are in the same directory, so publication is atomic and cannot overwrite a backup.
ln -T -- "$temporary" "$destination"
printf 'Curve SQLite backup: %s (SHA-256 %s)\n' "$destination" "$actual"
