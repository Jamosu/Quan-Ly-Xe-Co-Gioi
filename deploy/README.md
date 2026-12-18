# Triển khai Fleet trên máy chủ mới

Bản bàn giao riêng chứa các image Docker đang chạy, dữ liệu MariaDB đầy đủ tại thời điểm xuất, tệp máy chủ, bản đồ và cấu hình Tracksolid, HRM. GitHub chỉ chứa công cụ cài đặt. Không dùng mã cũ ở thư mục gốc hoặc chạy thêm gps/prepare.py cho gói này.

## Cài đặt

Dùng máy Linux x86_64 mới trong mạng nội bộ, Docker Engine với Compose hỗ trợ env_file format raw (2.30+), Bash, GnuPG, OpenSSL, curl, iproute2, gzip, tar, coreutils và cmp. Dành ít nhất 8 GB trống. Giới hạn cổng TCP 3120 trong LAN/VPN. Máy cần kết nối được dịch vụ Tracksolid và HRM. Phối hợp với quản trị viên để tránh hai máy cùng lấy GPS vượt hạn mức.

Nhận gói Fleet-3120.tar.gpg từ chủ hệ thống và mật khẩu qua kênh riêng. Kiểm tra SHA-256 do chủ hệ thống cung cấp. Chỉ chạy bộ cài từ nguồn tin cậy. Chạy tại thư mục gốc của bản mã tương ứng hoặc thư mục bàn giao có deploy/ bên trong.

```bash
sudo bash deploy/install.sh /duong-dan/Fleet-3120.tar.gpg
```

Nhập mật khẩu mở gói một lần. Trình cài chọn IPv4 theo tuyến mặc định. Nếu máy có nhiều card mạng hoặc không có tuyến mặc định, thêm IPv4 LAN của máy làm tham số thứ hai. Không phải điền lại thông tin GPS. Tên đăng nhập và mật khẩu Fleet giữ theo bản chụp. Khóa JWT và mật khẩu MariaDB được tạo riêng.

Trình cài kiểm tra gói, nạp image tại chỗ, nhập vào volume mới và đối chiếu số dòng từng bảng trước khi bật API. Trình cài dừng nếu thấy cài đặt Fleet hiện có. Không chạy trên máy nguồn. Giữ kín /opt/fleet-transfer và bản sao lưu. Không đưa bất kỳ tệp nào trong đó vào Git.

## Nghiệm thu

- Mở địa chỉ HTTPS cuối lệnh. Phân phối riêng chứng chỉ công khai /opt/fleet-transfer/fleet-ca.crt cho máy trạm sau khi xác minh dấu vân tay. Không sao chép khóa CA.
- Đăng nhập bằng tài khoản được cấp, kiểm tra đội xe, kế hoạch, nhật ký, GPS trực tiếp, thời điểm cập nhật, lớp bản đồ và lịch sử hành trình. Trình cài kiểm tra cấu hình GPS, phiên bản web và API yêu cầu xác thực. Cần xác nhận kết nối thật từ mạng đích.
- Bản sao độc lập từ thời điểm xuất. Dữ liệu phát sinh sau đó không tự đồng bộ. Chính sách lưu lịch sử GPS theo máy nguồn. Kiểm tra kết nối HRM và quyền mở liên kết chứng từ bên ngoài.
- APK và QR gốc nếu có thuộc máy nguồn. Khi địa chỉ hoặc CA thay đổi, cần phát hành bản Android và QR phù hợp trước khi dùng trên điện thoại.

Nếu cài đặt bị gián đoạn sau khi tạo thư mục, kiểm tra bằng quyền root tại /opt/fleet-transfer với docker compose ps -a và docker compose logs --tail 60. Không xóa volume hoặc chạy nhập lại trên dữ liệu đang có. Khi cần dừng, dùng docker compose stop tại thư mục đó. Sao lưu trước khi phục hồi.
