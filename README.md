# AG Go Video Editor

Chỉnh sửa video trên web và xuất MP4, CapCut hoặc Adobe Premiere Pro.

1. Sao chép `.env.example` thành `.env`, điền cấu hình Cloudflare R2 và PostgreSQL.
2. Chạy `docker compose up -d --build` rồi mở [localhost:3000](http://localhost:3000).

Nếu đã có dữ liệu Docker, giữ tên dự án Compose cũ bằng `COMPOSE_PROJECT_NAME` trong `.env`.
