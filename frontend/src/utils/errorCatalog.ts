/**
 * Hệ thống Danh mục Mã lỗi & Giải mã lỗi hệ thống THACO AGRI Fleet
 */

export interface SystemErrorDetail {
  code: string;
  name: string;
  category: 'NETWORK' | 'AUTH' | 'PERMISSION' | 'DATA' | 'SERVER' | 'UNKNOWN';
  cause: string;
  remedy: string;
}

export function gpsRateLimitDelay(error: unknown): number | null {
  const response = (error as { response?: { status?: number; data?: { error?: { code?: string; retryAfterMs?: number } } } } | null)?.response;
  const detail = response?.data?.error;
  if (response?.status !== 503 || detail?.code !== 'TRACKSOLID_RATE_LIMIT') return null;
  const delay = detail.retryAfterMs;
  return typeof delay === 'number' && Number.isFinite(delay) && delay > 0 ? Math.max(1000, delay) : 60000;
}

/**
 * Danh mục các lỗi thường gặp trong hệ thống Quản lý Xe Cơ Giới THACO AGRI
 */
export const COMMON_SYSTEM_ERRORS: SystemErrorDetail[] = [
  // 1. Lỗi Mạng & Kết nối (Network & Connectivity)
  {
    code: 'ERR_NETWORK',
    name: 'Lỗi kết nối máy chủ (Network Error)',
    category: 'NETWORK',
    cause: 'Trình duyệt không thể kết nối đến máy chủ Backend (Port 3001). Nguyên nhân phổ biến: Máy chủ backend chưa được khởi động, bị tắt đột ngột, tường lửa/antivirus chặn cổng hoặc đứt mạng nội bộ.',
    remedy: '1. Kiểm tra máy chủ backend có đang chạy không (chạy lệnh "npm run dev:backend" hoặc "npm run dev:all"). 2. Kiểm tra đường truyền mạng hoặc kiểm tra xem port 3001 có đang bị chiếm dụng không.',
  },
  {
    code: 'ECONNREFUSED',
    name: 'Từ chối kết nối (Connection Refused)',
    category: 'NETWORK',
    cause: 'Máy chủ từ chối kết nối TCP. Dịch vụ Backend API chưa được lắng nghe trên cổng 3001.',
    remedy: 'Khởi động dịch vụ Backend API bằng lệnh "npm run dev:backend" trong thư mục dự án.',
  },
  {
    code: 'ECONNABORTED',
    name: 'Hết thời gian chờ phản hồi (Timeout)',
    category: 'NETWORK',
    cause: 'Yêu cầu gửi đi nhưng quá thời gian giới hạn mà máy chủ không phản hồi (do tải dữ liệu GPS/Excel quá lớn hoặc mạng quá chậm).',
    remedy: 'Kiểm tra tốc độ kết nối mạng, giảm bớt phạm vi ngày lọc hoặc thử lại sau vài giây.',
  },

  // 2. Lỗi Xác thực & Phiên làm việc (Authentication & Session)
  {
    code: 'HTTP_401',
    name: 'Xác thực thất bại (Unauthorized)',
    category: 'AUTH',
    cause: 'Tên đăng nhập hoặc mật khẩu không chính xác, hoặc Token xác thực (JWT) đã hết hạn/không hợp lệ.',
    remedy: 'Kiểm tra lại tài khoản và mật khẩu được cấp. Nếu phiên làm việc hết hạn, hãy đăng nhập lại.',
  },
  {
    code: 'DRIVER_ROLE_RESTRICTED',
    name: 'Vai trò tài xế không được truy cập',
    category: 'AUTH',
    cause: 'Tài khoản đăng nhập có vai trò TÀI XẾ (DRIVER). Hệ thống Quản lý Xe cơ giới chỉ dành cho Quản lý đơn vị, Điều phối viên và Quản trị viên.',
    remedy: 'Tài xế vui lòng sử dụng ứng dụng "Điều xe & Tác nghiệp Mobile" để nhận lệnh vận chuyển.',
  },

  {
    code: 'HTTP_402',
    name: 'Chưa sử dụng được dịch vụ',
    category: 'PERMISSION',
    cause: 'Dịch vụ chưa cho phép thực hiện yêu cầu này.',
    remedy: 'Liên hệ quản trị viên để kiểm tra quyền sử dụng dịch vụ.',
  },

  // 3. Lỗi Phân quyền (Authorization & Permissions)
  {
    code: 'HTTP_403',
    name: 'Không có quyền truy cập (Forbidden)',
    category: 'PERMISSION',
    cause: 'Tài khoản đã đăng nhập nhưng không có vai trò hoặc quyền hạn (Role / Permission) để thực hiện tác vụ này (Ví dụ: xem dữ liệu ngoài phạm vi Đơn vị / Xí nghiệp được phân công).',
    remedy: 'Liên hệ Quản trị viên hệ thống (Super Admin) để được cấp quyền quản lý đơn vị hoặc phân quyền bổ sung.',
  },

  // 4. Lỗi Dữ liệu & Nghiệp vụ (Data & Validation)
  {
    code: 'HTTP_400',
    name: 'Yêu cầu không hợp lệ (Bad Request)',
    category: 'DATA',
    cause: 'Dữ liệu gửi lên máy chủ bị thiếu các trường bắt buộc, sai định dạng (ngày tháng, số điện thoại, tọa độ GPS) hoặc vi phạm quy tắc nghiệp vụ.',
    remedy: 'Kiểm tra lại toàn bộ các ô nhập liệu trong biểu mẫu, đảm bảo điền đủ các trường có dấu sao đỏ (*).',
  },
  {
    code: 'HTTP_404',
    name: 'Không tìm thấy dữ liệu (Not Found)',
    category: 'DATA',
    cause: 'Bản ghi phương tiện, đơn vị, chuyến xe hoặc đường dẫn API yêu cầu không tồn tại trong cơ sở dữ liệu.',
    remedy: 'Kiểm tra lại mã xe hoặc bấm nút "Làm mới" trên thanh tiêu đề để đồng bộ lại danh mục mới nhất.',
  },
  {
    code: 'HTTP_409',
    name: 'Xung đột dữ liệu (Conflict)',
    category: 'DATA',
    cause: 'Biển số xe, mã MMTB, mã IMEI thiết bị GPS hoặc tài khoản đã tồn tại trong hệ thống, không thể tạo trùng lặp.',
    remedy: 'Kiểm tra danh sách hiện có để tránh nhập trùng biển số hoặc mã MMTB.',
  },
  {
    code: 'HTTP_422',
    name: 'Dữ liệu không xử lý được (Unprocessable Entity)',
    category: 'DATA',
    cause: 'Dữ liệu hợp lệ về mặt kỹ thuật nhưng vi phạm ràng buộc logic vận hành (Ví dụ: ngày kết thúc trước ngày bắt đầu, gán tài xế đang bị tạm đình chỉ).',
    remedy: 'Điều chỉnh lại các mốc thời gian hoặc chọn tài xế/xe ở trạng thái sẵn sàng làm việc.',
  },

  // 5. Lỗi Máy chủ (Server & Database)
  {
    code: 'HTTP_500',
    name: 'Lỗi nội bộ máy chủ (Internal Server Error)',
    category: 'SERVER',
    cause: 'Máy chủ Backend gặp lỗi xử lý ngoại lệ nội bộ hoặc câu truy vấn cơ sở dữ liệu (MySQL / Prisma) bị lỗi.',
    remedy: 'Kiểm tra log console của Backend để xác định lỗi chi tiết hoặc liên hệ đội ngũ kỹ thuật phần mềm.',
  },
  {
    code: 'HTTP_502',
    name: 'Cổng kết nối máy chủ bị lỗi (Bad Gateway)',
    category: 'SERVER',
    cause: 'Máy chủ Reverse Proxy (Nginx/Vite Proxy) không nhận được phản hồi hợp lệ từ máy chủ API Backend.',
    remedy: 'Khởi động lại tiến trình backend và kiểm tra cấu hình cổng kết nối API.',
  },
  {
    code: 'HTTP_503',
    name: 'Dịch vụ tạm thời gián đoạn (Service Unavailable)',
    category: 'SERVER',
    cause: 'Máy chủ Backend đang quá tải, đang bảo trì hoặc mất kết nối đến tài khoản Tracksolid GPS.',
    remedy: 'Đợi 1-2 phút rồi bấm "Làm mới" hoặc kiểm tra cấu hình tài khoản Tracksolid trong file .env.',
  },
];
