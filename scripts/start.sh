#!/usr/bin/env bash

set -euo pipefail
set -m

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
UV_CACHE_DIR="${UV_CACHE_DIR:-${TMPDIR:-/tmp}/studio-uv-cache}"
API_HOST="${STUDIO_API_HOST:-127.0.0.1}"
API_PORT="${STUDIO_API_PORT:-8000}"
WEB_HOST="${STUDIO_WEB_HOST:-127.0.0.1}"
WEB_PORT="${STUDIO_WEB_PORT:-5173}"

api_pid=""
web_pid=""

cleanup() {
  local pid

  # Each background job has its own process group, including its descendants.
  for pid in "$web_pid" "$api_pid"; do
    if [[ -n "$pid" ]]; then
      kill -TERM -- "-$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
}

port_in_use() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

if port_in_use "$API_PORT"; then
  printf 'API 端口 %s 已被占用，请停止已有服务后重试。\n' "$API_PORT" >&2
  exit 1
fi

if port_in_use "$WEB_PORT"; then
  printf '前端端口 %s 已被占用，请停止已有服务后重试。\n' "$WEB_PORT" >&2
  exit 1
fi

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mkdir -p "$UV_CACHE_DIR"

(
  cd "$ROOT_DIR"
  export UV_CACHE_DIR
  uv run --project apps/server uvicorn app.main:app \
      --app-dir apps/server --host "$API_HOST" --port "$API_PORT"
) &
api_pid=$!

(
  cd "$ROOT_DIR/apps/web"
  STUDIO_DEV_API="${STUDIO_DEV_API:-http://${API_HOST}:${API_PORT}}" \
    pnpm dev --host "$WEB_HOST" --port "$WEB_PORT" --strictPort
) &
web_pid=$!

printf '正在启动造物 Studio\n'
printf '前端: http://%s:%s/\n' "$WEB_HOST" "$WEB_PORT"
printf '后端: http://%s:%s/api/v1/health\n' "$API_HOST" "$API_PORT"
printf '按 Ctrl-C 停止前后端服务\n'

# macOS's system Bash has no wait -n.
while kill -0 "$api_pid" 2>/dev/null && kill -0 "$web_pid" 2>/dev/null; do
  sleep 1
done

if kill -0 "$api_pid" 2>/dev/null; then
  wait "$web_pid"
else
  wait "$api_pid"
fi
