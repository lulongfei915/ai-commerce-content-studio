#!/usr/bin/env bash
# 单机部署统一入口：固定 compose 文件与 env 文件，避免漏参数。
# 例：./single.sh up -d --build
#     ./single.sh logs -f api
#     ./single.sh exec api python -m app.entrypoints.create_account --help
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if [[ ! -f .env.single ]]; then
  printf '缺少 deploy/.env.single。先执行：cp .env.single.example .env.single 并填写。\n' >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  printf '未找到 docker，请先安装 Docker Engine 与 compose 插件。\n' >&2
  exit 1
fi

exec docker compose -f compose.single.yml --env-file .env.single "$@"
