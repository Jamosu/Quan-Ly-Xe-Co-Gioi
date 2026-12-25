# Driver flow

Driver identity is `User` with `role=DRIVER`; operational detail is held in `DriverProfile` and assignment records.

Keep these dimensions separate:

- Employment: `DANG_LAM_VIEC` / `DA_NGHI_VIEC`.
- Shift availability: `SAN_SANG`, `DANG_VAN_HANH`, `NGHI_PHEP_CA`.
- Account: `User.isActive`.
- Assignment: driver-management, vehicle-driver, and work-driver assignment histories.
- Compliance: license and health-check expiry fields.

Driver lifecycle actions happen through work-order/dispatch endpoints. Do not compress these independent statuses into a new enum.

## Nhắc công việc trong ngày trên điện thoại

Trong Nhật ký tài xế mở **Cá nhân → Nhắc việc trên điện thoại**, chọn giờ Việt Nam (mặc định 06:00) và bật quyền thông báo cho từng thiết bị. Trên iPhone thêm trang vào Màn hình chính và mở từ biểu tượng. Chạm thông báo để mở Hôm nay, đăng nhập lại nếu đã hết phiên. Đăng xuất hoặc tắt để hủy trên máy đang dùng.

Máy chủ kiểm tra mỗi phút từ giờ đã chọn. Chỉ lấy lịch của tài xế từ `FleetWorkService.mine`, bỏ việc dừng và đã hết giờ. Khi còn việc, gửi một bản tổng hợp và báo thay đổi nếu nội dung lịch thay đổi. Web Push hoạt động khi đóng trang với HTTPS, quyền thông báo và kết nối tới dịch vụ đẩy. Trình duyệt và hệ điều hành quyết định thời gian hiển thị.

Trước khi phát hành, áp dụng migration `20261225070000_driver_push_devices`, đặt ba biến máy chủ `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Dùng cặp khóa ổn định riêng của Fleet, giữ khóa riêng ngoài source. Không lưu nội dung đăng ký push vào nhật ký. Môi trường phát triển nếu chưa đặt biến nào sẽ tạo khóa người dùng tại ~/.thaco-agri/fleet-vapid.json. Không gửi từ máy chủ UNIT_DISPATCH.

### Kiểm tra vận hành

Sau khi bật, chọn **Gửi thử sau 15 giây** rồi đóng trang. Chức năng chỉ gửi tới thiết bị đang đăng ký của tài khoản hiện tại, giới hạn một yêu cầu mỗi phút trên mỗi tiến trình. Không gửi thông tin chuyến xe trong tin thử. Không đồng nhất việc máy chủ nhận yêu cầu với việc điện thoại đã hiện thông báo.

Nhật ký cần giữ các ca đã khóa để đối chiếu. Khi gửi nhắc việc, chỉ lấy lịch còn hiệu lực, chưa khóa đợt, chưa dừng và chưa hết giờ. Kiểm tra tài khoản còn hoạt động và quyền xem lịch trước khi gửi. Ứng dụng chính thức của tài xế Cơ giới là trang nhat-ky-tai-xe.html. Ứng dụng Expo đồng bộ lệnh Điều xe là luồng riêng.

Trong cấu hình Docker Compose có service backend, driver_push_keys được gắn ở /app/var/driver-push, riêng tài khoản chạy API. VAPID_KEY_DIR và VAPID_SUBJECT cho phép tạo một lần và dùng lại cặp khóa tại đây nếu chưa cấu hình đủ 3 biến VAPID. Không xóa volume khi cập nhật. Nếu máy chủ dùng cấu hình Compose khác cần đối chiếu service và thư mục lưu bền vững trước khi áp dụng. Không dùng thư mục upload công khai.

Khi phát hành phải đối chiếu phiên bản và sao lưu trên máy chủ chính, kiểm tra các migration đang chờ, áp dụng riêng thay đổi driver_push_devices và xác minh chỉ mục, khóa ngoại. Kiểm tra driver-sw.js được trả đúng JavaScript, trang tài xế đăng ký qua HTTPS, chạm mở Hôm nay, đổi giờ, thoát trên máy dùng chung và xác nhận nhận tin khi màn hình khóa trên máy thử. Trang không cần mở nhưng thiết bị cần quyền thông báo và kết nối tới dịch vụ đẩy.
