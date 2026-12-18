import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, expect, it } from 'vitest';
import { apiErrorMessage, apiFileErrorMessage } from './apiError';
import { apiClient } from './client';
import { useAppStore } from '../store/useAppStore';

const originalAdapter = apiClient.defaults.adapter;
it('decodes workbook download errors so an empty selection has a clear message', async () => {
  const message = 'Không có đợt đang mở và còn khối lượng để giao việc.';
  const blob = new Blob();
  Object.defineProperty(blob, 'text', { value: async () => JSON.stringify({ message }) });
  expect(await apiFileErrorMessage(failure(409, blob))).toBe(message);
});
it('keeps workbook business errors through the shared response interceptor', async () => {
  const message = 'Không có đợt đang mở và còn khối lượng để giao việc.';
  const blob = new Blob();
  Object.defineProperty(blob, 'text', { value: async () => JSON.stringify({ message }) });
  apiClient.defaults.adapter = async config => { throw new AxiosError('Request failed', undefined, config, undefined, {
    config, status: 409, data: blob, headers: {}, statusText: '',
  }); };
  await expect(apiClient.post('/fleet-work/batches/assignment-excel', { batchIds: [1] }, { responseType: 'blob' })).rejects.toMatchObject({ response: { data: { message } } });
});
afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
  useAppStore.setState({ headerAlert: null });
});

const failure = (status?: number, data: unknown = {}) => new AxiosError(
  'Request failed with status code ' + status,
  status ? undefined : 'ERR_NETWORK',
  undefined,
  undefined,
  status ? { status, data, headers: {}, statusText: '', config: {} as never } : undefined,
);

it('distinguishes network, server, authentication and permission errors from missing data', () => {
  expect(apiErrorMessage(failure())).toContain('Kiểm tra mạng');
  expect(apiErrorMessage(failure(500))).toContain('Máy chủ gặp lỗi');
  expect(apiErrorMessage(failure(401))).toContain('Phiên đăng nhập');
  expect(apiErrorMessage(failure(403))).toContain('quyền');
  expect(apiErrorMessage(failure(404))).toContain('Không tìm thấy dữ liệu');
});

it('keeps readable business instructions and hides technical error details', () => {
  const changed = 'Xe vừa được cập nhật. Tải lại hồ sơ trước khi sửa.';
  expect(apiErrorMessage(failure(409, { message: changed }))).toBe(changed);
  const busy = 'Xí nghiệp đang đối chiếu ngoại lệ. Vui lòng thử lại.';
  expect(apiErrorMessage(failure(503, { message: busy, error: { statusCode: 503 } }))).toBe(busy);
  const detail = 'Invalid this.db.fleetFieldInspection.findMany invocation';
  expect(apiErrorMessage(failure(500, { message: detail, error: detail }))).not.toContain('findMany');
  expect(apiErrorMessage(failure(503, { message: detail, error: { statusCode: 503 } }))).not.toContain('findMany');
});

it.each([
  [402, 'Payment Required', 'Hiện chưa sử dụng được dịch vụ này. Vui lòng liên hệ quản trị viên để kiểm tra.'],
  [502, '<html>502 Bad Gateway</html>', 'Hệ thống chưa nhận được phản hồi từ máy chủ. Vui lòng thử lại sau ít phút.'],
  [504, 'Gateway Timeout', 'Máy chủ phản hồi quá lâu. Vui lòng thử lại sau ít phút.'],
])('shows a readable message in both the header and older screens for status %s', async (status, data, message) => {
  apiClient.defaults.adapter = async config => {
    throw new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, undefined, {
      config, status, data, statusText: '', headers: new AxiosHeaders(),
    });
  };
  await expect(apiClient.get('/field-inspections')).rejects.toMatchObject({ message, response: { status, data: { message } } });
  expect(useAppStore.getState().headerAlert).toMatchObject({ type: 'error', message });
});
