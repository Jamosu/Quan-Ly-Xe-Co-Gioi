# Fleet trên Docker
Dùng nhánh main. Máy chủ cần Docker Compose v2 và flock.
Tạo .env với quyền 600, gồm HOST_IP là IPv4 LAN, DB_PASS, ROOT_PASS và JWT_SECRET là ba chuỗi ngẫu nhiên riêng tạo bằng openssl rand -hex 32.
Chạy ./deploy.sh --init duy nhất khi MySQL mới trống. Tạo quản trị viên riêng qua Prisma với passwordHash bcrypt. Không tự nạp dump hay seed.
Truy cập https://<HOST_IP>:3120. Caddy cấp chứng chỉ nội bộ, cần xác minh CA qua SSH trước khi tin cậy.
Cập nhật bằng ./deploy.sh sau khi duyệt thay đổi trên nhánh triển khai. Sao lưu MySQL và uploads trước khi cập nhật. Thay đổi schema cần xem xét và áp dụng riêng. Không xóa volume.
Kiểm tra docker compose -f compose.fleet.yaml ps, trang chủ, API đăng nhập và quyền truy cập. Chỉ dùng nội bộ.
