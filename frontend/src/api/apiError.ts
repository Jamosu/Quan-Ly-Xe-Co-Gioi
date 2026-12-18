import axios from 'axios';
import { gpsRateLimitDelay } from '../utils/errorCatalog';

export async function apiFileErrorMessage(error: unknown): Promise<string> {
  if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
    try {
      const data = JSON.parse(await error.response.data.text());
      return apiErrorMessage({ ...error, isAxiosError: true, response: { ...error.response, data } });
    } catch { /* Keep the normal response message when the body is not JSON. */ }
  }
  return apiErrorMessage(error);
}

const technicalMessage = /request failed|network error|bad gateway|service unavailable|internal server error|unauthorized|forbidden|not found|bad request|payment required|gateway time[- ]?out|\bhttps?[_ -]?[45]\d{2}\b|^\s*\[?[45]\d{2}\]?\s*$|<[^>]*>|prisma|(?:this\.(?:db|prisma))|\bECONN\w+\b/i;

export function apiErrorMessage(error: unknown): string {
  if (axios.isCancel(error)) return '';
  if (!axios.isAxiosError(error)) return error instanceof Error ? error.message : 'Không thể thực hiện thao tác. Vui lòng thử lại.';
  const status = error.response?.status;
  const raw = error.response?.data?.message;
  const detail = (Array.isArray(raw) ? raw : [raw])
    .filter((part): part is string => typeof part === 'string' && !technicalMessage.test(part))
    .map(part => part.trim())
    .filter(Boolean)
    .join('. ');

  if (!error.response) {
    return ['ECONNABORTED', 'ETIMEDOUT'].includes(error.code || '')
      ? 'Máy chủ phản hồi quá lâu. Vui lòng thử lại.'
      : 'Không kết nối được với hệ thống. Kiểm tra mạng rồi thử lại.';
  }
  switch (status) {
    case 400:
    case 422:
      return detail || 'Thông tin chưa hợp lệ. Hãy kiểm tra các mục đã nhập rồi thử lại.';
    case 401:
      return detail || (error.config?.url === '/auth/login'
        ? 'Không đăng nhập được. Hãy kiểm tra tên tài khoản và mật khẩu.'
        : 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    case 402:
      return 'Hiện chưa sử dụng được dịch vụ này. Vui lòng liên hệ quản trị viên để kiểm tra.';
    case 403:
      return detail || 'Bạn không có quyền thực hiện thao tác này. Hãy liên hệ quản trị viên nếu cần truy cập.';
    case 404:
      return detail || 'Không tìm thấy dữ liệu được yêu cầu. Hãy kiểm tra thông tin hoặc tải lại trang.';
    case 408:
      return 'Yêu cầu mất quá nhiều thời gian. Vui lòng thử lại.';
    case 409:
      return detail || 'Dữ liệu có thể vừa thay đổi hoặc đã tồn tại. Hãy tải lại và kiểm tra trước khi lưu.';
    case 413:
      return detail || 'Nội dung gửi lên quá lớn. Nếu đang tải tệp, hãy chọn tệp nhỏ hơn.';
    case 429:
      return 'Bạn vừa gửi quá nhiều yêu cầu. Vui lòng đợi một lát rồi thử lại.';
    case 502:
      return 'Hệ thống chưa nhận được phản hồi từ máy chủ. Vui lòng thử lại sau ít phút.';
    case 503:
      if (gpsRateLimitDelay(error) !== null) return 'Đang chờ cập nhật dữ liệu GPS. Hệ thống sẽ tự thử lại.';
      if (/tracksolid/i.test(detail)) return 'Tạm thời chưa lấy được dữ liệu GPS. Vui lòng thử lại sau.';
      if (error.response.data?.error?.statusCode === 503 && detail) return detail;
      return 'Dịch vụ tạm thời gián đoạn. Vui lòng thử lại sau ít phút.';
    case 504:
      return 'Máy chủ phản hồi quá lâu. Vui lòng thử lại sau ít phút.';
    default:
      if (status && status >= 500) return 'Máy chủ gặp lỗi khi xử lý yêu cầu. Vui lòng thử lại hoặc báo quản trị viên.';
      return detail || 'Không xử lý được yêu cầu. Hãy kiểm tra thông tin rồi thử lại.';
  }
}
