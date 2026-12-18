import { canUseGpsKmzUpload, canUsePath } from '../../store/usePermissions';
import { allowed, group, task, Topics, user } from './task';

const manage = () => allowed('gps','edit') && (['SUPER_ADMIN','DISPATCHER'].includes(user()?.role || '') ||
  user()?.role === 'FARM_MANAGER' && group() === 'A03');
const fences = () => allowed('menuGpsFences') && allowed('gps');
const draw = () => fences() && ['SUPER_ADMIN','DISPATCHER'].includes(user()?.role || '');
const connections = [
  task('Ghép GPS lần đầu hoặc thay thiết bị', [
    'Trên bản đồ chọn **Kết nối xe mới**. Nếu đang ở trang thiết bị, chọn **Quản lý kết nối xe**.',
    'Trong **Kết nối GPS với xe**, tìm IMEI hoặc tên thiết bị chưa ghép. Đối chiếu model và mã trên thiết bị trước khi chọn.',
    'Ở **Xe cần kết nối**, tìm biển số hoặc mã xe. Nếu xe chưa có hồ sơ, cần tạo hồ sơ trước. Nếu đang thay thiết bị, đối chiếu IMEI cũ rồi đánh dấu xác nhận thay.',
    'Bấm **Xác nhận ghép GPS**. Nếu báo trùng, kiểm tra lại cặp xe và IMEI thay vì chọn thiết bị khác để thử.'
  ], 'Kiểm tra thiết bị đã gắn đúng xe và thời điểm nhận tín hiệu gần nhất.', manage),
  task('Ngắt kết nối GPS', ['Mở quản lý kết nối và chọn xe đã ghép.', 'So số **IMEI đang ghép** với thiết bị cần tháo. Đánh dấu **Xác nhận nếu muốn ngắt kết nối hiện tại**.', 'Bấm **Ngắt kết nối** rồi mở lại xe để kiểm tra.'], 'Xe không còn ghép IMEI cũ. Muốn xem dữ liệu mới cần ghép đúng thiết bị.', manage)
];

function alarms(offline: boolean) {
  return [
    task(offline ? 'Tra thời điểm mất kết nối hoặc mất tín hiệu' : 'Tìm sự kiện vượt tốc độ hoặc qua vùng', [
      'Chọn **Xe / MMTB**. Mở **Bộ lọc nâng cao**, chọn giờ bắt đầu, kết thúc hoặc dùng Hôm nay, Hôm qua.',
      offline ? 'Ở **Loại sự kiện**, chọn **Mất kết nối** hoặc **Tín hiệu định vị**. Bấm **Xem dữ liệu**.' : 'Ở **Loại sự kiện**, chọn **Tốc độ** hoặc **Vùng giám sát / tuyến**. Bấm **Xem dữ liệu**.',
      'Thu hẹp theo mã xe, biển số, tên sự kiện hoặc IMEI. Bấm dòng để mở popup **Sự kiện GPS**.',
      'Đối chiếu giờ sự kiện với giờ định vị và thuộc tính nguồn. Nếu có tọa độ, xem điểm trên bản đồ. Dùng **Mở hành trình của xe** để tra lại đúng khoảng giờ.'
    ], 'Khi nguồn không cung cấp tọa độ hoặc ngưỡng, không thể kết luận vị trí hoặc mức vượt chỉ từ dòng đó.'),
    task('Đổi trang nguồn và xuất sự kiện', ['Sau khi lọc, dùng **Trang nguồn sau** hoặc **Trang nguồn trước**. Mỗi trang nguồn có tối đa 100 sự kiện mọi loại.', 'Nếu một trang trống sau lọc, kiểm tra trang kế. Khi chạm giới hạn 1.000 sự kiện, chia nhỏ khoảng ngày rồi **Xem dữ liệu** lại.', 'Chọn xuất file ở bảng và mở **su-kien-gps.xlsx**.'], 'Tệp chỉ gồm kết quả lọc trên trang nguồn hiện tại. Lặp lại cho các trang cần đối chiếu.')
  ];
}

export const gps: Topics = {
  '/gps/playback': [
    task('Chọn xe và tra hành trình theo giờ', [
      'Có thể lọc xe theo trạng thái GPS hiện tại bằng các thẻ phía trên. Dưới ô chọn xe, so sánh lần định vị và lần kết nối cuối cùng theo giờ Việt Nam. Bấm **Xe / MMTB**, gõ mã hoặc biển số rồi chọn đúng dòng. Chỉ xe đã ghép GPS trong phạm vi đang xem mới xuất hiện.',
      'Chọn **Từ ngày**, sau đó chọn **Đến ngày** để xem nhiều ngày liên tiếp. Mặc định xem từ 00:00 ngày đầu đến hết 24:00 ngày cuối, riêng hôm nay xem đến hiện tại. Mở **Bộ lọc bổ sung** nếu cần giới hạn **Từ giờ** và **Đến giờ**.',
      'Trên Fleet 3120, lịch hiển thị hai tháng theo giờ Việt Nam. Chỉ chọn được ngày có chấm xanh. Ngày chờ đồng bộ hoặc chưa có điểm bị khóa. Khi ngày đang chọn không có dữ liệu, Fleet mở ngày có điểm gần nhất. Chọn tối đa 31 ngày mỗi lượt, đến thời điểm hiện tại.',
      'Hành trình tự tải khi chọn ngày hoặc thay đổi khoảng giờ hợp lệ. Kiểm tra biển số và số **Mẫu định vị** sau khi tải.'
    ], 'Trong hai tháng gần nhất, Fleet đọc hành trình đã lưu. Nếu chưa đồng bộ đủ, chờ tác vụ nền rồi bấm Làm mới trên header. Nếu không có mẫu, thử khoảng giờ xe thực sự hoạt động. Nếu danh sách xe trống, kiểm tra phạm vi đơn vị và việc ghép thiết bị.'),
    task('Phát lại, đổi tốc độ và dừng đúng thời điểm', [
      'Khi hành trình tải xong, chuyển sang **Bản đồ** trên điện thoại. Xem thời điểm bắt đầu và kết thúc đường đi.',
      'Bấm **Phát hành trình** dưới bản đồ. Chọn **Tốc độ phát** 1×, 8×, 32× hoặc 128×. Đây là tốc độ phát lại, không phải vận tốc xe.',
      'Kéo thanh **Vị trí phát hành trình** đến đoạn cần kiểm tra. Thao tác kéo sẽ dừng phát. Hoặc bấm **Tạm dừng** khi đến vị trí cần xem.',
      'Đọc thời gian và tốc độ tại điểm đã chọn. Bấm **Về đầu** để xem lại hoặc **Phát hành trình** để tiếp tục.'
    ], 'Nút phát cần các mẫu có thời gian khác nhau. Đường màu cam là đoạn đã đi đến điểm đang phát, màu xanh là đoạn còn lại. Đoạn thiếu mẫu chỉ có giá trị tham khảo.'),
    task('Tìm một điểm GPS trong danh sách', [
      'Ở ô **Thời gian hoặc kiểu định vị**, nhập phần thời gian hoặc loại định vị cần tìm. Trên điện thoại chuyển sang **Danh sách**.',
      'Trong **Các điểm trong hành trình**, bấm đúng dòng thời gian. Trình phát dừng và chuyển đến mốc của điểm được chọn.',
      'Chọn **Hiện tất cả** để đối chiếu vĩ độ, kinh độ, vệ tinh, trạng thái ACC và cờ gửi bù. Trên điện thoại chuyển lại **Bản đồ** để xem vị trí.'
    ], '0 km/h là tốc độ tại mẫu. Đối chiếu thêm các mẫu liền kề trước khi xác định thời gian dừng.'),
    task('Tải đường đi KML và bảng điểm Excel', ['Chọn xe và khoảng thời gian, rồi chờ hành trình tự tải.', 'Khi có điểm, bấm **Xuất KML** để tải đường đi của cả khoảng đã tra. Ô tìm điểm không cắt ngắn tệp KML.', 'Để lấy dữ liệu từng điểm, lọc bảng rồi bấm xuất tại **Các điểm trong hành trình**. Mở **hanh-trinh-gps.xlsx** để xem giờ, tọa độ và tốc độ.'], 'Nếu KML bị khóa, kiểm tra số mẫu đã tải.')
  ],
  '/gps/realtime': [
    task('Đọc 5 trạng thái Tracksolid', ['Chọn Đang di chuyển, Dừng bật ACC, Dừng xe, Mất kết nối hoặc Chưa kích hoạt để lọc xe.', 'Bấm **Tổng số thiết bị** để trở về các xe đã ghép.'], 'Xe mất kết nối quá 7 ngày đã nằm trong tổng mất kết nối. Xe chưa ghép không nằm trong tổng thiết bị.'),
    task('Định vị xe và đọc dữ liệu mới nhất', ['Gõ biển số, mã MMTB, đơn vị hoặc IMEI ở **Tìm xe GPS**.', 'Lọc đơn vị, loại xe và trạng thái. Trên điện thoại chọn **Danh sách**, bấm xe rồi mở **Bản đồ**.', 'Đọc giờ cập nhật, vận tốc, địa chỉ, tài xế và công việc hôm nay trên thẻ xe. Kéo thẻ nếu che điểm định vị.', 'Chọn **Mở vị trí trên Google Maps** nếu cần xem tọa độ trên bản đồ ngoài.'], 'Với xe mất tín hiệu, đây là vị trí ghi nhận gần nhất.'),
    task('Tra lại đường đi của xe đang chọn', ['Chọn xe trên bản đồ để hiện thẻ thông tin.', 'Bấm **Xem hành trình** và kiểm tra đúng biển số.', 'Chọn thời gian, đợi hành trình tải xong rồi bấm **Phát hành trình**.'], 'Khi cần đối chiếu một điểm, bấm vào dòng thời gian trong bảng.', () => canUsePath('/gps/playback')),
    task('Hiện vùng và lớp phủ trên bản đồ', ['Bật **Hiện vùng giám sát** và tìm tên hoặc mã vùng.', 'Chọn vùng cần so sánh, bấm **Xem toàn vùng**. Bật lớp KMZ phù hợp nếu có.', 'Chọn lại xe để so vị trí với ranh giới. Tắt lớp che khuất hoặc chỉnh độ mờ.'], 'Lựa chọn hiển thị chỉ ảnh hưởng bản đồ đang xem.', fences),
    task('Đổi biểu tượng trên một xe', ['Chọn xe → **Điều chỉnh xe**.', 'Trong **Thông tin xe & biểu tượng**, chọn hình cần dùng và kiểm tra đúng mã xe.', 'Bấm **Lưu biểu tượng**, đóng popup và kiểm tra lại điểm xe.'], 'Màu biểu tượng phụ thuộc tình trạng GPS.', manage),
    ...connections,
    task('Đổi chu kỳ cập nhật GPS', ['Mở **Cài đặt GPS** và tìm **Chu kỳ cập nhật GPS**.', 'Chọn 30, 45, 60 hoặc 120 giây. Thay đổi được lưu ngay cho hệ thống.', 'Đợi hết thông báo đang lưu rồi kiểm tra lại giá trị.'], 'Tracksolid có thể giới hạn tần suất nên dữ liệu thực tế đến chậm hơn.', 'gpsPollingAdministration.polling'),
    task('Cấu hình lưu trữ hành trình', ['Chọn **Lưu trữ hành trình**.', 'Nhập **Số ngày giữ nguyên điểm** từ 1 đến 365 và **Tỷ lệ giảm điểm** từ 0 đến 99%. Dùng 0% nếu cần giữ toàn bộ điểm.', 'Kiểm tra tác động trước khi bấm **Lưu cài đặt**.'], 'Mặc định giữ nguyên 7 ngày. Sau đó mỗi ngày của từng xe được giảm đều 30%, luôn giữ điểm đầu và cuối. Ví dụ 100 điểm còn 70. Thay đổi tỷ lệ không khôi phục điểm đã giảm và không thay đổi thời hạn lưu hai tháng trên Fleet 3120.', 'gpsPollingAdministration.retention')
  ],
  '/doi-xe/gps-cam-bien': [
    task('Tra IMEI và chẩn đoán tình trạng kết nối', ['Chọn thẻ trạng thái để lọc danh sách. Bấm **Tổng số thiết bị** để bỏ lọc trạng thái. Tìm mã thiết bị, IMEI hoặc xe đi kèm.', 'Chọn mắt ở **Tác vụ**. Đối chiếu xe gắn kèm, model, SIM, nhà mạng và cảm biến.', 'So sánh **Định vị cuối cùng** (thời gian ghi nhận tọa độ) và **Kết nối cuối cùng** (lần thiết bị báo kết nối) theo giờ Việt Nam. Có kết nối chưa chắc đã có tọa độ mới. Mở dữ liệu thiết bị và vị trí Tracksolid khi cần đối chiếu.'], 'Nếu sai xe, ghi lại cặp mã xe và IMEI trước khi điều chỉnh.'),
    ...connections
  ],
  '/gps/geofence': [
    task('Tìm và xem một vùng giám sát', ['Gõ tên hoặc mã tại **Tìm vùng**. Chọn loại Khu vực hoặc Đường và trạng thái.', 'Bấm xem trên dòng để định vị vùng. Kiểm tra tọa độ, bán kính hoặc đường biên.', 'Mở lịch sử cập nhật để kiểm tra thông tin người thay đổi.'], 'So sánh đúng vùng với ranh giới thực tế trước khi chỉnh sửa.', fences),
    task('Bật, tắt và điều chỉnh lớp phủ KMZ', ['Mở **Chi tiết lớp phủ KMZ** và chọn tệp theo khu liên hợp.', 'Bấm **Bật cả tệp** hoặc chọn từng lớp. Bấm **Đến lớp** để đưa bản đồ về vùng có dữ liệu.', 'Đánh dấu lớp cần áp dụng độ mờ và kéo thanh **Độ mờ**. Dùng **Tắt cả tệp** nếu muốn tạm ẩn.'], 'Bật tắt trong phiên xem không xóa tệp. Nếu chưa có lớp, kiểm tra phạm vi đã chọn.'),
    task('Tải một hoặc nhiều tệp KMZ lên', ['Mở **Chi tiết lớp phủ KMZ → Thêm KMZ**. Trong popup **Thêm lớp phủ KMZ**, chọn khu liên hợp được cấp.', 'Ở **Tệp KMZ**, chọn một hoặc nhiều tệp .kmz rồi bấm **Thêm tệp**.', 'Đọc số lớp và số đối tượng không hiển thị của từng tệp. Đóng popup, bật lớp và bấm **Đến lớp**.'], 'Người dùng cùng phạm vi sẽ thấy tệp hoạt động. Cách bật lớp riêng cho từng phiên.', () => canUseGpsKmzUpload()),
    task('Vẽ đa giác, hình tròn hoặc đường', ['Chọn **Vẽ vùng Geofence mới**, đặt tên và chọn màu bằng bảng màu hoặc mã HEX.', 'Chọn **Khu vực → Đa giác** rồi bấm các đỉnh lần lượt. Với **Hình tròn**, nhập bán kính theo mét và chọn tâm. Với **Đường**, bấm các điểm theo thứ tự, không khép kín.', 'Có thể nhập vĩ độ và kinh độ rồi **Thêm điểm**. Dùng **Bỏ điểm cuối** hoặc **Vẽ lại** nếu sai.', 'Kiểm tra hình nháp, bấm **Lưu vùng** và tìm lại theo tên.'], 'Chỉ khi lưu, vùng mới được ghi vào hệ thống nội bộ.', () => draw() && allowed('gps','create')),
    task('Sửa hình, ngưng hoạt động hoặc kích hoạt lại', ['Chọn vùng được phép sửa, bấm **Điều chỉnh hình vẽ**.', 'Kiểm tra điểm, màu và hình dạng. Bấm **Lưu vùng** hoặc **Hủy vẽ** để bỏ thay đổi.', 'Để tạm ẩn, bấm **Ngưng hoạt động** tại cột trạng thái. Lọc vùng ngưng rồi bấm **Kích hoạt** để dùng lại.'], 'Kiểm tra trạng thái và lịch sử cập nhật vùng.', () => draw() && allowed('gps','edit')),
    task('Xóa vùng nội bộ', ['Đối chiếu mã và tên vùng cần ngưng.', 'Bấm biểu tượng xóa để mở **Xóa vùng giám sát nội bộ**.', 'Bấm **Xác nhận xóa vùng** khi đúng, hoặc **Hủy** để giữ nguyên.'], 'Vùng ngừng hoạt động, lịch sử vẫn được giữ.', () => draw() && allowed('gps','delete'))
  ],
  '/gps/speed-alert': alarms(false),
  '/gps/offline-logs': alarms(true),
  '/canh-bao/lich-su': [
    task('Tìm kết luận hoặc lý do bỏ qua cảnh báo', ['Đối chiếu số **Đã xử lý** và **Đã bỏ qua** ở phần tổng hợp.', 'Tìm theo nội dung cảnh báo, phân hệ hoặc lý do trong **Nhật ký xử lý**.', 'Chọn **Hiện tất cả** để đọc kết luận, người xử lý, thời gian phát sinh và kết thúc.'], 'Bảng này dùng tra cứu các cảnh báo đã kết thúc.'),
    task('Đối chiếu một cảnh báo với các lần phát sinh khác', ['Gõ phần tiêu đề chung để tìm các dòng liên quan.', 'So cột phân hệ và thời điểm phát sinh. Đọc kết luận của từng lần, tránh lấy lý do của dòng khác.', 'Xóa từ khóa để trở về danh sách đầy đủ.'], 'Dùng cả thời gian và người xử lý để xác định đúng lần kết thúc.')
  ]
};
