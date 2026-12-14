#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
env_file=${1:-.env}
if [[ ! -f "$env_file" ]]; then
  echo "Thiếu tệp cấu hình triển khai." >&2
  exit 1
fi

TAG=$(git rev-parse --short=12 HEAD)
export TAG

# Thư mục cấu hình Docker riêng: ~/.docker trên VPS do root/Coolify dùng chung cho các web khác
# (khóa buildx thuộc root nên user triển khai không build được, đổi quyền thì đụng tới Coolify).
export DOCKER_CONFIG="$HOME/.docker-video-editor"
mkdir -p "$DOCKER_CONFIG"

# Chỉ ghép hai tệp này để tránh nạp override và volume của môi trường phát triển.
compose=(docker compose --project-name ag-go-video-editor-prod --env-file "$env_file"
  -f docker-compose.yml -f docker-compose.prod.yml)

"${compose[@]}" config --quiet
"${compose[@]}" build api web
"${compose[@]}" up -d --wait --wait-timeout 120 postgres

# Nếu migration lỗi, giữ nguyên hai container ứng dụng đang chạy.
"${compose[@]}" run --rm --no-deps -T api node dist/scripts/migrate.js
"${compose[@]}" up -d --no-build --wait --wait-timeout 120
echo "Đã triển khai phiên bản $TAG."
