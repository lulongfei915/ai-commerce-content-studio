#!/usr/bin/env bash
# 单机备份：MySQL 逻辑备份 + MinIO 数据目录 + 配置文件。
# 用法：sudo BACKUP_ROOT=/var/backups/studio ./backup.sh
# 建议放在凌晨无人使用时执行；脚本会短暂停掉 minio 再打包，保证文件一致。
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/studio}"
KEEP_DAYS="${KEEP_DAYS:-7}"
STAMP="$(date +%Y%m%d-%H%M%S)"
TARGET="$BACKUP_ROOT/$STAMP"

umask 077
mkdir -p "$TARGET"

printf '备份到 %s\n' "$TARGET"

# 1. MySQL：single-transaction 保证 InnoDB 一致性，并记录 binlog 位点。
# 用 root 而不是业务账号：--source-data 需要 RELOAD 权限。
./single.sh exec -T mysql sh -c \
  'exec env MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -uroot --single-transaction --source-data=2 --no-tablespaces studio' \
  > "$TARGET/mysql.sql"
printf 'MySQL 完成：%s\n' "$(wc -c < "$TARGET/mysql.sql") 字节"

# 2. 对象存储：停服务再打包，避免半写状态。
VOLUME="$(docker volume ls --format '{{.Name}}' | grep -E '(^|_)minio-data$' | head -n1 || true)"
if [[ -z "$VOLUME" ]]; then
  printf '未找到 minio-data 卷，跳过对象备份。\n' >&2
else
  ./single.sh stop minio >/dev/null
  trap './single.sh start minio >/dev/null || true' EXIT
  docker run --rm -v "$VOLUME:/data:ro" -v "$TARGET:/backup" alpine:3.20 \
    tar czf /backup/minio-data.tar.gz -C /data .
  ./single.sh start minio >/dev/null
  trap - EXIT
  printf 'MinIO 完成：%s\n' "$(wc -c < "$TARGET/minio-data.tar.gz") 字节"
fi

# 3. 配置（含口令，目录权限 700）。
cp .env.single "$TARGET/env.single"
chmod 700 "$TARGET"

# 4. 清理超过保留期的备份。
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime "+$KEEP_DAYS" -exec rm -rf {} +

du -sh "$TARGET"
printf '备份完成。恢复步骤见 docs/部署/阿里云单机部署.md。\n'
