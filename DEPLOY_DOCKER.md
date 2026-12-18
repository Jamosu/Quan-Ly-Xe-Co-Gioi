# Cài Fleet qua HTTPS trên cổng 3120

## Chọn cách triển khai

Dùng hướng dẫn này cho máy Linux mới, Docker Engine có Compose v2 hỗ trợ `up --wait`, Bash, Git, flock, curl và OpenSSL. Kiểm tra cổng TCP 3120 còn trống, máy có Internet để lấy image và gói npm. Dùng tài khoản có quyền Docker.

Bản này chạy web React, API NestJS, MariaDB 10.11 và Caddy. Chỉ web mở cổng ra máy chủ. Máy chủ cũ dùng MySQL hoặc đã có dữ liệu cần kế hoạch chuyển đổi và bản sao lưu riêng. Không chạy `--init` trên các máy đó. Nếu có bộ bàn giao đã mã hóa, dùng [quy trình phục hồi](deploy/README.md) trên máy trống thay cho quy trình dưới đây.

## Cài mới

```bash
git clone --branch main https://github.com/Jamosu/Quan-Ly-Xe-Co-Gioi.git
cd Quan-Ly-Xe-Co-Gioi
bash deploy.sh --init 127.0.0.1
cat .fleet/admin-password
```

Địa chỉ trên chỉ cho phép truy cập ngay tại máy cài. Với máy chủ LAN, thay `127.0.0.1` trong lệnh cài bằng IPv4 thực có trên máy, ví dụ `192.0.2.10` là địa chỉ minh họa. Giới hạn cổng 3120 cho máy quản trị đến khi đổi mật khẩu. Dùng chính địa chỉ đã chọn khi mở trình duyệt.

Script tạo cấu hình riêng trong `.fleet/`, dựng image, kiểm tra database trống và nhập [schema](deploy/schema.sql) với 106 bảng ứng dụng, 4 cột tự tính và 4 trigger. Không có lịch sử `_prisma_migrations`, bản ghi xe, nhân sự, GPS hoặc tài liệu của máy nguồn. Script tạo duy nhất một quản trị viên ban đầu, rồi thử đăng nhập qua HTTPS. Không chạy thêm seed, db push, migrate deploy, docker-compose.yml hoặc gps/prepare.py.

| Mục | Ví dụ khi chạy trên máy cài |
|---|---|
| Trang đăng nhập | https://127.0.0.1:3120 |
| Tên đăng nhập | `admin` |
| Mật khẩu lần đầu | Nội dung `.fleet/admin-password`, 40 ký tự ngẫu nhiên |
| Vai trò | `SUPER_ADMIN` của Fleet, phạm vi toàn bộ KLH |
| API | `/api` trên cùng địa chỉ HTTPS |

Caddy tạo CA riêng. Lấy **chỉ chứng chỉ công khai** `.fleet/root.crt` qua kênh tin cậy. So sánh kết quả `openssl x509 -in .fleet/root.crt -noout -fingerprint -sha256` trên máy chủ và máy khách trước khi cài vào kho CA tin cậy. Đăng nhập, đổi mật khẩu, lưu trong trình quản lý mật khẩu rồi bỏ tệp mật khẩu dùng lần đầu. Đổi nội dung tệp không đổi mật khẩu trong database. Không dùng lại mật khẩu ví dụ trong tài liệu phát triển cho tài khoản mới.

## Cấu hình theo đơn vị

- [Biến máy chủ](deploy/fleet.env.example) mô tả `.fleet/server.env`. Trình cài tự sinh ba khóa riêng. Đừng thay khóa database sau khởi tạo chỉ bằng cách sửa tệp.
- [Danh sách gợi ý](deploy/login-accounts.example.json) nằm ở `.fleet/login/login-accounts.json`. Nội dung công khai trước đăng nhập. Chỉ ghi tên mẫu, không ghi mật khẩu hoặc thông tin cá nhân. Dùng `[]` để ẩn gợi ý.
- [GPS và HRM](deploy/integrations.env.example) nằm ở `.fleet/integrations.env`. Điền thông tin Tracksolid do nhà cung cấp cấp riêng và gắn thiết bị với xe. Với HRM, đặt URL HTTPS và hai khóa, giữ cách viết `VE_PHEP_SECRECT_KEY` theo API. Sao chép [mẫu phạm vi](deploy/hrm.example.json) vào `.fleet/config/hrm.json` và thay mã, ID, đơn vị theo nguồn nhân sự được phép. Cập nhật container API sau khi sửa biến môi trường.
- Tạo danh mục đơn vị, xe, nhân sự và nhóm quyền theo dữ liệu của đơn vị. Kiểm tra **Phân quyền → Nhóm quyền → Chỉnh sửa** bằng tài khoản quản trị trước khi cấp quyền. Nhân viên phải có vai trò phần mềm phù hợp. Tài khoản quản trị web không đăng nhập app tài xế.
- Đặt tài liệu tham chiếu ở `.fleet/references/` và ảnh hướng dẫn đã được phép chia sẻ ở `.fleet/guide/`. Ảnh chụp màn hình nội bộ không đi kèm. Các liên kết localhost trong Excel minh họa cần thay bằng địa chỉ máy mới trước khi nhập.
- Để build Android, đặt `EXPO_PUBLIC_API_BASE_URL=https://192.0.2.10:3120/api` trong `Frontend_Driver/.env` với IP thật. Chép CA công khai của máy mới vào `Frontend_Driver/fleet_ca.crt` trước khi tạo dự án Android bằng Expo. Xem [hướng dẫn app](Frontend_Driver/README.md). Build và ký riêng rồi đặt `THACO-AGRI-Driver.apk` và `THACO-AGRI-Driver-QR.png` trong `.fleet/driver/` để Caddy phục vụ. Không đưa khóa ký vào thư mục này.

## Kiểm tra và khởi động lại

```bash
fleet_compose() {
  docker compose -p fleet-public --env-file .fleet/server.env -f compose.fleet.yaml "$@"
}
fleet_compose ps
fleet_compose logs --tail 50 api web
curl --cacert .fleet/root.crt https://127.0.0.1:3120/fleet-web-version.json
fleet_compose up -d --no-build
```

Nếu cài gián đoạn, kiểm tra log và trạng thái trước khi tiếp tục. Khi chắc chắn database vẫn trống và đã tạo đủ cấu hình, chạy `bash deploy.sh --resume` để dùng lại cấu hình và kiểm tra database trống trước khi nhập schema. Nếu đã có bảng, không nhập lại schema. Kiểm tra tài khoản trước khi xử lý bước còn thiếu. Không xóa volume để thử lại.

Trước cập nhật, sao lưu database, `.fleet/` và volume `uploads`, `runtime`, `tls`. Kiểm tra thay đổi schema, áp dụng migration đã duyệt riêng nếu cần. Sau khi lấy mã đã duyệt, chạy `bash deploy.sh` để dựng lại web và API. Lệnh này không tự kéo Git, nhập SQL hay tạo lại tài khoản. Không công khai tệp cấu hình đã điền, log, khóa CA, bản sao lưu hoặc dữ liệu nghiệp vụ.
