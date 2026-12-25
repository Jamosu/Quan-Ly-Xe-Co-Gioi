
const countries = { VN: 'vi', KH: 'km', US: 'en' };
const locales = { vi: 'vi-VN', km: 'km-KH', en: 'en-US' };
const messages = {
  phoneTitle: ['Nhắc việc trên điện thoại','Phone notifications','ការជូនដំណឹងតាមទូរស័ព្ទ'],
  phoneTime: ['Công việc hôm nay · UTC+7','Today’s work · UTC+7','ការងារថ្ងៃនេះ · UTC+7'],
  phoneEnable: ['Bật thông báo','Enable notifications','បើកការជូនដំណឹង'],
  phoneDisable: ['Tắt thông báo','Disable notifications','បិទការជូនដំណឹង'],
  phoneTest: ['Gửi thử sau 15 giây','Test in 15 seconds','សាកល្បងក្នុងរយៈពេល ១៥ វិនាទី'],
  phoneQueued: ['Đóng trang ngay. Máy chủ sẽ gửi thử sau 15 giây.','Close the page now. A test will be sent in 15 seconds.','បិទទំព័រឥឡូវនេះ។ ការសាកល្បងនឹងផ្ញើក្នុងរយៈពេល ១៥ វិនាទី។'],
  phoneSave: ['Lưu giờ nhắc','Save time','រក្សាទុកម៉ោង'],
  phoneOn: ['Đã bật nhắc việc trên máy này.','Reminders enabled on this device.','បានបើកការជូនដំណឹង។'],
  phoneOff: ['Đã tắt thông báo.','Reminders disabled.','បានបិទការជូនដំណឹង។'],
  hello: ['Xin chào,', 'Hello,', 'សួស្តី'],
  todayWork: ['Công việc hôm nay', 'Today’s work', 'ការងារថ្ងៃនេះ'],
  upcoming: ['Sắp tới', 'Upcoming', 'ខាងមុខ'],
  history: ['Lịch sử', 'History', 'ប្រវត្តិ'],
  historyWork: ['Lịch sử công việc', 'Work history', 'ប្រវត្តិការងារ'],
  nextWork: ['Công việc sắp tới', 'Upcoming work', 'ការងារខាងមុខ'],
  personal: ['Cá nhân', 'Profile', 'ផ្ទាល់ខ្លួន'],
  profile: ['Thông tin cá nhân', 'Personal information', 'ព័ត៌មានផ្ទាល់ខ្លួន'],
  fullName: ['Họ và tên', 'Full name', 'ឈ្មោះពេញ'],
  code: ['Mã tài khoản', 'Account code', 'លេខកូដគណនី'],
  phone: ['Số điện thoại', 'Phone number', 'លេខទូរស័ព្ទ'],
  assigned: ['Được giao', 'Assigned', 'បានចាត់តាំង'],
  waiting: ['Chờ nhận', 'Pending', 'រង់ចាំទទួល'],
  receivedAt: ['Đã nhận lúc', 'Received at', 'បានទទួលនៅម៉ោង'],
  continue: ['Tiếp tục', 'Continue', 'បន្ត'],
  sampleDriver: ['Tài xế mẫu DP1 (Koun Mom)', 'DP1 sample driver (Koun Mom)', 'អ្នកបើកបរគំរូ DP1 (Koun Mom)'],
  signIn: ['Đăng nhập', 'Sign in', 'ចូលប្រើ'],
  signOut: ['Đăng xuất', 'Sign out', 'ចាកចេញ'],
  country: ['Quốc gia', 'Country', 'ប្រទេស'],
  chooseCountry: ['Chọn quốc gia', 'Select a country', 'ជ្រើសរើសប្រទេស'],
  username: ['Tên đăng nhập', 'Username', 'ឈ្មោះអ្នកប្រើ'],
  password: ['Mật khẩu', 'Password', 'ពាក្យសម្ងាត់'],
  refresh: ['Làm mới', 'Refresh', 'ធ្វើបច្ចុប្បន្នភាព'],
  myWork: ['Công việc của tôi', 'My work', 'ការងាររបស់ខ្ញុំ'],
  workDate: ['Ngày làm việc', 'Work date', 'ថ្ងៃធ្វើការ'],
  previousDay: ['Ngày trước', 'Previous day', 'ថ្ងៃមុន'],
  nextDay: ['Ngày sau', 'Next day', 'ថ្ងៃបន្ទាប់'],
  today: ['Hôm nay', 'Today', 'ថ្ងៃនេះ'],
  noTasks: ['Chưa có công việc được giao trong ngày.', 'No work assigned for this day.', 'មិនមានការងារចាត់តាំងសម្រាប់ថ្ងៃនេះទេ។'],
  equipmentName: ['Tên MMTB', 'Equipment name', 'ឈ្មោះគ្រឿងចក្រ'],
  workLocation: ['Vị trí làm việc', 'Work location', 'ទីតាំងធ្វើការ'],
  jobName: ['Hạng mục công việc', 'Work item', 'ប្រភេទការងារ'],
  notes: ['Ghi chú', 'Notes', 'កំណត់សម្គាល់'],
  loading: ['Đang tải dữ liệu…', 'Loading…', 'កំពុងផ្ទុក…'],
  offline: ['Mất kết nối. Kiểm tra mạng rồi thử lại.', 'Connection lost. Check your network and try again.', 'ការតភ្ជាប់បានផ្តាច់។ សូមពិនិត្យបណ្តាញ ហើយព្យាយាមម្តងទៀត។'],
  server: ['Máy chủ chưa phản hồi. Vui lòng thử lại.', 'The server is unavailable. Please try again.', 'ម៉ាស៊ីនមេមិនឆ្លើយតប។ សូមព្យាយាមម្តងទៀត។'],
  loginFailed: ['Đăng nhập không thành công. Kiểm tra tên đăng nhập và mật khẩu.', 'Sign-in failed. Check your username and password.', 'ចូលប្រើមិនបាន។ សូមពិនិត្យឈ្មោះអ្នកប្រើ និងពាក្យសម្ងាត់។'],
  driverOnly: ['Dùng tài khoản tài xế để đăng nhập.', 'Sign in with a driver account.', 'សូមចូលប្រើដោយប្រើគណនីអ្នកបើកបរ។'],
  sessionExpired: ['Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.', 'Your session expired. Please sign in again.', 'វគ្គចូលប្រើបានផុតកំណត់។ សូមចូលប្រើម្តងទៀត។'],
  denied: ['Tài khoản không có quyền thực hiện thao tác này.', 'Your account does not have access to this action.', 'គណនីរបស់អ្នកមិនមានសិទ្ធិធ្វើសកម្មភាពនេះទេ។'],
  notFound: ['Không tìm thấy công việc.', 'The assignment could not be found.', 'រកមិនឃើញការងារទេ។'],
  conflict: ['Phân công đã thay đổi. Vui lòng xem lại công việc.', 'The assignment has changed. Review the updated details.', 'ការងារបានផ្លាស់ប្តូរ។ សូមពិនិត្យព័ត៌មានលម្អិតម្តងទៀត។'],
  invalid: ['Kiểm tra các số liệu và trường bắt buộc rồi thử lại.', 'Check the readings and required fields, then try again.', 'សូមពិនិត្យទិន្នន័យ និងប្រអប់ចាំបាច់ រួចព្យាយាមម្តងទៀត។'],
  openOnServer: ['Mở trang công việc từ máy chủ Fleet.', 'Open the assignments page from the Fleet server.', 'សូមបើកទំព័រការងារពីម៉ាស៊ីនមេ Fleet។'],
  driverDiary: ['Công việc của tài xế', 'Driver assignments', 'ការងាររបស់អ្នកបើកបរ'],
  acknowledge: ['Xác nhận đã nhận', 'Confirm receipt', 'បញ្ជាក់ថាបានទទួល'],
  acknowledged: ['Đã nhận', 'Received', 'បានទទួល'],
  awaitingAcknowledgement: ['Chưa xác nhận', 'Awaiting confirmation', 'រង់ចាំការបញ្ជាក់'],
  workStopped: ['Dừng việc do bảo dưỡng hoặc sửa chữa. Liên hệ điều phối. Thời điểm dừng', 'Stopped for service or repair. Contact dispatch. Stopped at', 'ផ្អាកការងារដើម្បីថែទាំ ឬជួសជុល។ សូមទាក់ទងអ្នកចាត់ចែង។ ម៉ោងផ្អាក'],
  viewOnly: ['Chỉ xem', 'View only', 'មើលតែប៉ុណ្ណោះ'],
  workSchedule: ['Giờ làm việc', 'Work schedule', 'ម៉ោងធ្វើការ'],
  plannedQuantity: ['Khối lượng kế hoạch', 'Planned quantity', 'បរិមាណតាមផែនការ'],
  details: ['Chi tiết công việc', 'Assignment details', 'ព័ត៌មានលម្អិតអំពីការងារ'],
  managementUnit: ['Đơn vị', 'Unit', 'អង្គភាព'],
};

let language = 'vi';
export const t = key => messages[key]?.[['vi','en','km'].indexOf(language)] ?? key;
export const locale = () => locales[language];
export const workName = (original, translations) => (typeof translations?.[language] === 'string' && translations[language].trim()) || original;
export const storedCountry = () => {
  try { return localStorage.getItem('fleet-driver-country') || ''; } catch { return ''; }
};
export function useCountry(country) {
  language = countries[country] || 'vi';
  document.documentElement.lang = language;
  document.title = t('driverDiary') + ' · THACO AGRI';
  document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
  document.querySelectorAll('[data-i18n-label]').forEach(node => { node.setAttribute('aria-label', t(node.dataset.i18nLabel)); });
  if (countries[country]) try { localStorage.setItem('fleet-driver-country', country); } catch {}
  return Boolean(countries[country]);
}
export function apiMessage(status, details, login) {
  if (status === 401) return t(login ? 'loginFailed' : 'sessionExpired');
  if (status >= 500 || status === 402) return t('server');
  if (language === 'vi' && details) return details;
  return t(({400:'invalid',403:'denied',404:'notFound',409:'conflict'})[status] || 'server');
}

