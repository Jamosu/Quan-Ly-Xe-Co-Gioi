# THACO AGRI Driver

Ứng dụng Android dành riêng cho tài xế, xây dựng bằng React Native + Expo SDK 57 và TypeScript.

## Tính năng chính

- Đăng nhập bằng tài khoản có vai trò `DRIVER` từ hệ thống Quản lý người dùng.
- Offline-first với SQLite: xem lệnh, ghi nhận thao tác, GPS và ảnh khi mất mạng.
- Hàng đợi đồng bộ có UUID chống ghi trùng; SOS và sự cố được ưu tiên trước.
- Tự đồng bộ khi có mạng, khi ứng dụng trở lại foreground và qua background task.
- Lưu JWT/refresh token trong SecureStore; xử lý xung đột mà không xóa dữ liệu tài xế.

## Bản thử nghiệm Android

Profile `test` gọi `https://cogioi.thacoagri.com.vn/api` qua HTTPS và dùng chứng chỉ hệ thống. Tên ứng dụng là **THACO AGRI Driver Test**, mã gói `com.thacoagri.driver.test` để cài song song với bản chính. Máy chủ nhận các thao tác đồng bộ thực tế. Chỉ dùng tài khoản và lệnh thử được phép trên máy này.

```bash
npm ci
npm run typecheck
npm test
eas build --platform android --profile test
```

Để build cục bộ trong bản clone sạch đã có Android SDK và JDK, dùng Bash trong `Frontend_Driver`

```bash
export APP_ENV=test
export EXPO_PUBLIC_API_BASE_URL=https://cogioi.thacoagri.com.vn/api
npx expo prebuild --platform android --no-install
cd android
./gradlew assembleRelease
```

Kiểm tra chữ ký và cài bản thử từ `android/app/build/outputs/apk/release/`. Không dùng khóa debug cho phát hành chính thức. Đăng nhập bằng tài khoản tài xế đang hoạt động do máy chủ này cấp.

## Máy chủ riêng

Các profile còn lại dùng `EXPO_PUBLIC_API_BASE_URL` theo [hướng dẫn HTTPS](../DEPLOY_DOCKER.md). Khi đổi máy chủ, tạo lại dự án native trong bản clone sạch để không dùng nhầm cấu hình, CA hoặc dữ liệu lưu tại máy.

## Nhắc việc trên Android

Trong trang cá nhân, chọn giờ theo dạng HH:mm (giờ Việt Nam) rồi nhấn Bật thông báo. Ứng dụng dùng expo-notifications để đặt nhắc cục bộ cho tối đa 7 ngày từ các lệnh điều xe và vận chuyển của tài xế đang đăng nhập. Đồng bộ thành công sẽ tính lại lịch, kể cả khi Android cho phép đồng bộ nền. Sau đăng xuất, ứng dụng hủy lịch nhắc. Chạm thông báo để về Hôm nay.

Cần cài bản Android đã build lại với module mới. Nếu máy chưa đồng bộ, lịch đã lưu có thể thiếu thay đổi mới. Tính năng này không dùng Firebase và không thay thế Web Push của Nhật ký tài xế Cơ giới. Kiểm thử trên thiết bị thật sau khi build.
