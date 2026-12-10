#!/usr/bin/env bash

set -euo pipefail
set -m

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
UV_CACHE_DIR="${UV_CACHE_DIR:-${TMPDIR:-/tmp}/studio-uv-cache}"
API_HOST="${STUDIO_API_HOST:-127.0.0.1}"
API_PORT="${STUDIO_API_PORT:-8000}"
WEB_HOST="${STUDIO_WEB_HOST:-127.0.0.1}"
WEB_PORT="${STUDIO_WEB_PORT:-5173}"
WORKER_CONCURRENCY="${STUDIO_WORKER_CONCURRENCY:-8}"
VIDEO_WORKER_CONCURRENCY="${STUDIO_VIDEO_WORKER_CONCURRENCY:-2}"
AUDIO_WORKER_CONCURRENCY="${STUDIO_AUDIO_WORKER_CONCURRENCY:-2}"

api_pid=""
web_pid=""
worker_pid=""
video_worker_pid=""
audio_worker_pid=""
scheduler_pid=""

cleanup() {
  local pid

  # Each background job has its own process group, including its descendants.
  for pid in "$scheduler_pid" "$audio_worker_pid" "$video_worker_pid" \
    "$worker_pid" "$web_pid" "$api_pid"; do
    if [[ -n "$pid" ]]; then
      kill -TERM -- "-$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
}

port_in_use() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

run_backend() (
  cd "$ROOT_DIR"
  export UV_CACHE_DIR
  export PYTHONPATH="$ROOT_DIR/apps/server${PYTHONPATH:+:$PYTHONPATH}"
  uv run --project apps/server "$@"
)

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

if ! run_backend python -m app.entrypoints.scheduler --check-broker; then
  printf '无法连接生成队列 Redis，请启动 Redis 并检查 REDIS_URL 后重试。\n' >&2
  exit 1
fi

run_backend uvicorn app.main:app \
  --app-dir apps/server --host "$API_HOST" --port "$API_PORT" &
api_pid=$!

run_backend celery -A app.entrypoints.worker:celery_app worker \
  --loglevel=INFO --pool=threads --concurrency="$WORKER_CONCURRENCY" \
  --prefetch-multiplier=1 --queues=studio-image,celery --hostname=studio-image@%h &
worker_pid=$!

run_backend celery -A app.entrypoints.worker:celery_app worker \
  --loglevel=INFO --pool=threads --concurrency="$VIDEO_WORKER_CONCURRENCY" \
  --prefetch-multiplier=1 --queues=studio-video --hostname=studio-video@%h &
video_worker_pid=$!

run_backend celery -A app.entrypoints.worker:celery_app worker \
  --loglevel=INFO --pool=threads --concurrency="$AUDIO_WORKER_CONCURRENCY" \
  --prefetch-multiplier=1 --queues=studio-audio --hostname=studio-audio@%h &
audio_worker_pid=$!

run_backend python -m app.entrypoints.scheduler &
scheduler_pid=$!

(
  cd "$ROOT_DIR/apps/web"
  STUDIO_DEV_API="${STUDIO_DEV_API:-http://${API_HOST}:${API_PORT}}" \
    pnpm dev --host "$WEB_HOST" --port "$WEB_PORT" --strictPort
) &
web_pid=$!

printf '正在启动造物 Studio\n'
printf '前端: http://%s:%s/\n' "$WEB_HOST" "$WEB_PORT"
printf '后端: http://%s:%s/api/v1/health\n' "$API_HOST" "$API_PORT"
printf '按 Ctrl-C 停止前端、API、生成 Worker 和调度器\n'

# macOS's system Bash has no wait -n.
while true; do
  for pid in "$api_pid" "$web_pid" "$worker_pid" "$video_worker_pid" \
    "$audio_worker_pid" "$scheduler_pid"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      wait "$pid"
      exit 0
    fi
  done
  sleep 1
done
