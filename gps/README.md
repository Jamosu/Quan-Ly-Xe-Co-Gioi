# GPS Fleet cho máy chủ riêng

Gói này cập nhật lịch sử hành trình và GPS cảm biến trên [phiên bản Fleet tương thích](https://github.com/Jamosu/Quan-Ly-Xe-Co-Gioi/tree/13f50820d690c78eb13ebbd0ec9df9d527294a0b). Nhánh main đã tích hợp bản GPS này trong backend và frontend. Chỉ cần chạy prepare.py nếu muốn dựng lại bản GPS riêng. Hãy chạy lệnh dưới đây để tạo bộ mã nguồn cần triển khai. Gói này chưa bao gồm quản lý lớp phủ KMZ.

## Chuẩn bị

Cần Git, Python 3.9+, Node.js 22, npm và MySQL. Chạy từ thư mục gốc của bản clone GitHub. Trên Windows có thể thay `python3` bằng `python`.

```sh
python3 gps/prepare.py ../fleet-gps
cd ../fleet-gps
```

Lệnh lấy hai thư mục backend và frontend từ commit công khai cố định, sau đó chép các tệp trong overlay và áp dụng login.patch cho bản cố định này. Nếu thiếu commit, Git sẽ tải từ GitHub. Lệnh dừng nếu thư mục đích đã tồn tại và không kết nối database.

## Cấu hình

Dùng mẫu backend/.env.example để tạo backend/.env riêng. Đặt DATABASE_URL trỏ tới MySQL của máy chủ, JWT_SECRET ngẫu nhiên, APP_URL và CORS_ORIGIN đúng địa chỉ web. Dùng tài khoản dịch vụ Tracksolid có quyền đọc danh sách thiết bị, vị trí và lịch sử. Điền giá trị thực ở máy chủ, không commit các tệp cấu hình.

```dotenv
BACKEND_APPLICATION=FLEET
GPS_HISTORY_PURGE_AFTER_TWO_MONTHS=true
TRACKSOLID_USER_ID=
TRACKSOLID_APP_KEY=
TRACKSOLID_APP_SECRET=
TRACKSOLID_USER_PWD_MD5=
```

TRACKSOLID_USER_PWD_MD5 là chuỗi MD5 gồm 32 ký tự hex. Nếu nhà cung cấp chỉ định endpoint khác, đặt TRACKSOLID_BASE_URL theo tài khoản. Giữ tất cả thông tin Tracksolid ở backend.

**Trước khi build** đặt `VITE_API_URL=/api` trong frontend/.env.production và cấu hình reverse proxy chuyển /api đến backend của bạn. Nếu dùng tên miền API riêng, đặt URL HTTPS đầy đủ gồm /api. Bỏ trống biến này có thể khiến giao diện gọi máy chủ mặc định của phiên bản gốc.

## Build và chạy

```sh
cd backend
npm ci
npx prisma generate
npm test -- src/gps
npm run build
cd ../frontend
npm ci
npm test -- src/pages/gps/GPSFeatures.spec.tsx src/components/maps
npm run build
cd ../backend
```

Cần database Fleet tương thích cùng tài khoản, quyền và danh mục xe của đơn vị. Kiểm tra `npx prisma migrate status` và sao lưu trước khi áp dụng migration bằng `npx prisma migrate deploy`. Không dùng dữ liệu mẫu hoặc bản dump của kho làm dữ liệu vận hành. Chạy API bằng `node dist/main.js` từ backend và phục vụ frontend/dist qua HTTPS với fallback về index.html. Cấp quyền GPS theo phạm vi xe và ghép IMEI đúng với thiết bị trên tài khoản Tracksolid.

## Kiểm tra vận hành

- Khi bật cả hai biến Fleet và tự xóa như trên, lịch sử được đồng bộ nền. Trang /gps/playback đọc database cục bộ, tối đa 31 ngày mỗi lượt. Ngày chưa có điểm sẽ chưa chọn được. Kiểm tra log GPS_HISTORY_SYNC và GPS_HISTORY_PASS. Nếu có GPS_HISTORY_RETRY, kiểm tra hạn mức Tracksolid. Việc tải đủ hai tháng phụ thuộc dữ liệu còn trên nhà cung cấp.
- Mặc định giữ nguyên bảy ngày gần nhất. Các ngày đủ dữ liệu sau đó được giảm đều 30% một lần, giữ điểm đầu và cuối. Kiểm tra thiết lập nếu máy chủ đã có chính sách riêng.
- **Bật GPS_HISTORY_PURGE_AFTER_TWO_MONTHS cho phép tự xóa dữ liệu GPS quá hai tháng lịch theo UTC+7.** Sao lưu trước khi bật. Khi tắt chế độ này, lịch sử có thể truy vấn nhà cung cấp và giới hạn bảy ngày mỗi lượt.
- Mở /doi-xe/gps-cam-bien để kiểm tra định vị và kết nối cuối. Trong /gps/playback chọn khoảng ngày, thêm giờ nếu cần và kiểm tra đoạn đã đi màu cam, đoạn còn lại màu xanh.

## Đăng nhập và kiểm tra hiệu năng

Từ lần sai thứ năm liên tiếp, API trả HTTP 401 kèm mã `LOGIN_HELP` và web hiện thông báo liên hệ Chuyên viên cơ giới hoặc CNTT. Người dùng được thử lại ngay. Bộ đếm theo ứng dụng và tên đăng nhập đã chuẩn hóa, đặt lại sau khi đăng nhập thành công. Mỗi tiến trình API giữ tối đa 10.000 khóa trong bộ nhớ và mất bộ đếm khi khởi động lại.

Báo cáo đội xe, GPS trực tiếp và lịch sử lưu cục bộ dùng chung truy vấn đang chạy khi phạm vi dữ liệu và điều kiện lọc trùng nhau. Kết quả hoặc lỗi không được lưu lại cho lần đọc kế tiếp.

Để đo trên máy phát triển, dùng bản backend đã build và MySQL cục bộ có sẵn schema `fleet_test` tương thích. Từ thư mục backend sau khi chuẩn bị mã, chạy lệnh sau với tệp cấu hình local.

```sh
node tests/fleet-read-load.cjs .env 1,10,25,50
```

Script chỉ đọc dữ liệu thử qua service và Prisma, không gọi nhà cung cấp GPS. Mỗi mức tải chạy ba lượt, báo thời gian p50 và p95 theo mili giây cùng số truy vấn SQL. Phần lịch sử chỉ chạy khi có điểm GPS còn trong thời hạn. Phép đo không bao gồm HTTP, đăng nhập hoặc thời gian trình duyệt hiển thị.
