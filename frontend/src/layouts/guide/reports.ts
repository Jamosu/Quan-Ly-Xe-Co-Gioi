import { operationalReportCodes, type ReportCode } from '../../../../backend/src/fleet-operations/operational-report-codes';
import { canUsePath } from '../../store/usePermissions';
import { allowed, group, task, Topics } from './task';

const vehicle = '/bao-cao/xe-ngay';
const fuel = '/bao-cao/nhien-lieu-theo-xe';
const month = (isFuel: boolean) => task(isFuel ? 'Lập bảng kê nhiên liệu của một xe' : 'Mở nhật ký hoạt động theo tháng', [
  'Chọn **Tháng báo cáo**. Muốn đối chiếu kỳ đã chốt, chọn lại tháng đó thay cho tháng hiện tại.',
  'Mở **Xe / MMTB**, nhập một phần mã hoặc tên. Bấm đúng mã trong danh sách, nhất là khi có nhiều xe cùng loại.',
  'Chờ bảng tự tải theo tháng và xe. So lại tiêu đề với mã vừa chọn. Nếu trống, kiểm tra kỳ, phạm vi đơn vị và dữ liệu nguồn của xe.',
  isFuel ? 'Đọc từng công việc cùng đơn vị tính. Chuyển **Hiện tất cả** để đối chiếu các cột nhiên liệu còn lại.' : 'Dò dòng theo ngày làm việc. Đổi từ **Cột chính** sang **Hiện tất cả** để đối chiếu dữ liệu nhập và kiểm tra.'
], 'Đổi xe hoặc tháng để tải lại bảng. Kiểm tra đúng xe trước khi in hoặc trích số liệu.');
const switchView = (toFuel: boolean) => task(toFuel ? 'Đối chiếu với bảng kê nhiên liệu' : 'Tìm ngày phát sinh trên nhật ký', [
  'Chọn xe và kỳ cần kiểm tra. Ghi lại công việc, số giờ hoặc km và số lít đang cần đối chiếu.',
  toFuel ? 'Trong menu **Báo cáo**, mở **Bảng kê nhiên liệu xe**. Tìm công việc có cùng đơn vị tính.' : 'Trong menu **Báo cáo**, mở **Nhật ký hoạt động xe**. Tìm các ngày có cùng công việc và các lần nhận nhiên liệu.',
  'Chọn lại cùng mã xe và tháng báo cáo. Cộng các ngày của cùng công việc, tách biệt giờ và km trước khi so với tổng tháng.'
], 'Nếu lệch, ghi lại mã xe, kỳ, công việc và ngày có chênh lệch để kiểm tra đầu vào.', () => canUsePath(toFuel ? fuel : vehicle));
const output = task('In chi tiết, xuất Word hoặc Excel', [
  'Chọn tháng và xe. Chờ tải xong đến khi các nút xuất được bật.',
  'Để in, chọn **In chi tiết**, so khổ giấy và ngắt trang ở bản xem trước rồi chọn máy in hoặc lưu PDF trong hộp thoại in.',
  'Để lấy tệp, chọn **Xuất Word** khi cần bản trình bày hoặc **Xuất Excel** để đối chiếu các dòng. Chờ trình duyệt tải xong.',
  'Mở tệp tại mục tải xuống, kiểm tra tên xe, tháng và dòng tổng. Khi đổi bộ lọc, xuất lại để lấy số liệu mới.'
], 'Tệp hoặc bản in phản ánh kỳ và xe được chọn lúc xuất.', 'export');

const report = (code: ReportCode, name: string, read: string, check: string, result: string) =>
  task(code + ' · ' + name, ['Mở **Báo cáo đang chọn**, chọn **' + code + '**. Kiểm tra kỳ và phạm vi đơn vị đang hiển thị.', read, check], result,
    () => allowed('operationalReports') && operationalReportCodes(group()).includes(code) || code === 'BC07' && allowed('diaryCompliance'));

export const reports: Topics = {
  '/dashboard': [
    task('Tách số lượng xe và máy móc thiết bị', [
      'Kiểm tra phạm vi ở đầu trang trước khi đọc thẻ tổng. Chọn **Xe** trong tổng số Xe/MMTB.',
      'Xem các nhóm xe và số lượng tương ứng. Chuyển sang **MMTB** để xem thiết bị riêng.',
      'Bỏ lựa chọn đang lọc để đối chiếu với tổng. Khi so tình trạng vận hành, chỉ lấy phần xe tương ứng.'
    ], 'Xác định số xe và số thiết bị riêng, tránh tính trùng thẻ tổng và thẻ thành phần.'),
    task('Tra xe chờ vận hành và tình trạng đội xe', [
      'Tìm phần **Trạng thái vận hành**. Chọn nhóm trạng thái cần rà soát.',
      'Để rà xe chưa chạy, mở phần đang chờ vận hành của xe cơ giới. Đọc mã xe và đơn vị của từng dòng.',
      'Đóng chi tiết và bỏ bộ lọc trước khi chuyển nhóm. Kiểm tra thời hạn trên các thẻ cảnh báo và mở nhóm cần xử lý.'
    ], 'Có danh sách xe theo tình trạng để bàn giao cho đơn vị phụ trách.'),
    task('Tìm một đơn vị ngoài danh sách phân bổ ban đầu', [
      'Đến biểu đồ phân bổ theo đơn vị. Nếu chưa thấy đơn vị, mở rộng danh sách hoặc nhập tên vào ô tìm.',
      'Chọn đúng đơn vị và xem phần xe, thiết bị đã phân bổ. Bấm vào mục cần tra để xem các dòng tương ứng.',
      'Xóa nội dung tìm, bỏ lọc và thu gọn để trở về nhóm đầu.'
    ], 'Danh sách ban đầu chỉ hiện một phần đơn vị. Kết quả tìm kiếm giúp tra cả các đơn vị ngoài phần đó.')
  ],
  '/workplace': [
    task('Bắt đầu ca và kiểm tra phạm vi hôm nay', [
      'Kiểm tra ngày hôm nay trên trang. So lại khu liên hợp và đơn vị đang chọn ở thanh dùng chung.',
      'Đọc từng thẻ sau khi tải xong. Nếu thẻ báo chưa được cấp quyền, bỏ qua khi đối chiếu số lượng.',
      'Khi chuyển đơn vị, chờ thẻ cập nhật. Dùng nút làm mới ở đầu trang để kiểm tra lại sau khi xử lý.'
    ], 'Các thẻ phản ánh công việc hôm nay trong phạm vi đang chọn.'),
    task('Tìm xe hoặc tài xế chưa được giao việc', [
      'Mở **Việc đã giao** để xem các việc đã có trong lịch hôm nay, đối chiếu xe và tài xế.',
      'Chọn **Xe chưa giao việc hôm nay**. Ghi mã xe còn trống và đóng danh sách.',
      'Chọn **Tài xế chưa được giao việc**. Đối chiếu nhân sự cùng đơn vị trước khi xếp việc.'
    ], 'Giữ lại mã xe và tên tài xế để tra lịch trước khi giao.', 'workAssignments.view'),
    task('Mở giao việc từ Workplace', [
      'So lịch hôm nay để tránh chọn lại xe hoặc người đã có việc.',
      'Chọn **Giao việc**, kiểm tra ngày và đơn vị trên trang mở ra.',
      'Chọn nguồn công việc phù hợp, hoàn tất phân công, về Workplace và mở lại **Việc đã giao**.'
    ], 'Đối chiếu xe và người trong danh sách vừa cập nhật.', 'workAssignments.create'),
    task('Đôn đốc nhật ký trong ngày', [
      'Xem số lượt nhật ký đã xác nhận. Mở nhóm chưa có nhật ký xác nhận.',
      'Đối chiếu xe và đơn vị với lịch hôm nay. Phân biệt lượt chưa nhập với lượt đã nhập còn chờ xác nhận.',
      'Sau khi đơn vị xử lý, làm mới ở đầu trang và rà lại hai nhóm.'
    ], 'Xác định các lượt vẫn còn thiếu xác nhận.', 'dailyReports.view'),
    ...[['workExceptions','ngoại lệ'],['exceptionExplanations','giải trình']].map(([key, title]) =>
      task('Kiểm tra danh sách ' + title, ['Tìm thẻ ' + title + ' của đơn vị.', 'Bấm **Mở danh sách** tương ứng. Kiểm tra khoảng ngày và trạng thái khi sang trang.', 'Mở dòng cần xử lý, đối chiếu mã xe, ngày và nội dung phát sinh.'], 'Dùng mã hồ sơ để theo dõi kết quả sau xử lý.', key + '.view'))
  ],
  [fuel]: [
    month(true),
    task('Tính lại định mức theo giờ hoặc km', [
      'Tìm đúng dòng công việc, đọc số giờ hoặc quãng đường đã tổng hợp trong kỳ.',
      'Đối chiếu đơn vị của suất tiêu hao. Với lít/giờ, lấy giờ nhân suất. Với lít/km, lấy km nhân suất.',
      'Ví dụ xe chạy 6 giờ với mức 8 lít/giờ thì định mức là 48 lít. So với dòng tương ứng trước khi cộng các công việc.',
      'Nếu thiếu suất, ghi mã công việc và loại xe cần kiểm tra. Không điền số 0 thay giá trị trống.'
    ], 'Có lượng định mức để đối chiếu theo từng công việc.'),
    task('Đọc Nhận trong kỳ, tồn và chênh lệch', [
      'Đọc **Nhận trong kỳ** theo xe. Khi một ô trải nhiều dòng công việc, chỉ lấy giá trị đó một lần.',
      'Kiểm tra số dư đầu và cuối kỳ trước khi tính sử dụng. Ví dụ nhận 50 lít và định mức 48 lít chưa đủ kết luận vượt 2 lít.',
      'Nếu tồn, sử dụng, chênh lệch hoặc đơn giá để trống, kiểm tra nguồn đối chiếu. Bảng hiện chưa có nguồn số dư và đơn giá để tự tính đủ các chỉ tiêu này.'
    ], 'Tách được lượng đã nhận và lượng theo định mức, tránh quy đổi ô thiếu dữ liệu thành hao hụt.'),
    switchView(false), output
  ],
  [vehicle]: [
    month(false),
    task('Xem chi tiết ngày và rà số liệu nhập', [
      'Tìm đúng ngày trong tháng, đọc **Tình trạng** và phần nhập liệu, bấm **Xem chi tiết ngày**.',
      'Trong cửa sổ chi tiết, đối chiếu công việc đã duyệt, giờ máy hoặc km và số lít với nhật ký ngày đó.',
      'Rà lũy kế đợt, ngoại lệ, kiểm tra và tuân thủ nếu có. Phân biệt số phát sinh trong ngày với số lũy kế.',
      'Chọn **Đóng**, mở ngày liền kề để xác định thời điểm bắt đầu chênh lệch.'
    ], 'Có ngày và số liệu cụ thể để kiểm tra lại nhật ký nguồn.'),
    switchView(true), output
  ],
  '/bao-cao/so-sanh-klh': [
    task('Chọn kỳ và so sánh các khu liên hợp', [
      'Mở **Bộ lọc** và chọn **Ngày**, **Tuần**, **Tháng**, **Năm** hoặc **Tùy chọn**. Với tùy chọn, nhập đủ từ ngày và đến ngày.',
      'Báo cáo tự cập nhật khi đổi kỳ. So cùng một chỉ tiêu giữa các khu liên hợp.',
      'Đọc **Tình trạng hiện tại** để so hiện trạng. Đổi sang **Phiếu trong kỳ** để xem số phát sinh theo khoảng đã tải.'
    ], 'Tách rõ hiện trạng tại lúc tra cứu và số phiếu trong kỳ.'),
    task('Tra hạn kiểm định và lịch sử một xe', [
      'Chọn phần kiểm định. Mở **Hạn hiện tại của tất cả xe** để so hạn còn hiệu lực, hoặc **Xe kiểm định trong kỳ** để xem các xe đã kiểm định.',
      'Chọn số liệu của khu liên hợp cần tra. Lọc danh sách chi tiết theo xe.',
      'Bấm mã xe hoặc dòng xe để xem thông tin đầy đủ và lịch sử. Đóng chi tiết rồi về tổng quan để đổi chỉ tiêu.'
    ], 'Đối chiếu đúng xe và phân biệt hạn hiện tại với lần kiểm định trong kỳ.'),
    task('Xuất bảng so sánh hoặc danh sách đang xem', [
      'Chọn kỳ và bấm **Tải**. Muốn lấy chi tiết, mở đúng nhóm và lọc danh sách trước.',
      'Chọn xuất Excel toàn bộ để lấy cả hai phần, hoặc xuất nội dung đang xem để lấy phần đã chọn.',
      'Mở tệp, kiểm tra các trang tính, khu liên hợp và mốc thời gian.'
    ], 'Có tệp đúng phạm vi cần gửi đối chiếu.', 'export')
  ],
  '/bao-cao/danh-sach-lenh-dieu-xe': [
    task('Tìm lệnh theo nghiệp vụ và đơn vị', [
      'Chọn **Giao nhận vận chuyển**, **Vận chuyển nội bộ** hoặc **Điều xe sản xuất** theo loại lệnh.',
      'Đặt kỳ và đơn vị. Kiểm tra thông báo nguồn dữ liệu. Nếu đang hiện mẫu, chỉ dùng để xem cách trình bày.',
      'Thu phóng để đọc thêm cột. Dùng **Xóa bộ lọc** khi cần tìm lại ở phạm vi rộng hơn.'
    ], 'Có danh sách lệnh đúng loại. Dữ liệu mẫu chưa thể dùng để chốt báo cáo.'),
    task('Kiểm tra km, năng suất và nhiên liệu của lệnh', [
      'Chọn dòng đúng mã lệnh, xe và ngày. Mở chi tiết.',
      'Đọc quãng đường và sản lượng cùng đơn vị tính, so với năng suất và nhiên liệu của lệnh.',
      'Chọn **Xem nhật ký** để rà dữ liệu theo ngày. Đóng phần chi tiết sau khi ghi nhận nội dung cần kiểm tra.'
    ], 'Truy được số tổng hợp về lệnh và ngày thực hiện.'),
    task('Chọn 23 hoặc 80 cột rồi tải Excel', [
      'Lọc danh sách. Nếu cần lấy một trang, chuyển đến trang đó trước.',
      'Bấm **Tải Excel**. Chọn **Bảng 23 cột** cho các chỉ tiêu chính hoặc **Bản đầy đủ 80 cột** để kiểm tra toàn bộ trường.',
      'Chọn **Tải toàn bộ** hoặc **Tải trang đang xem**. Nếu chọn nhầm khi đang xử lý, bấm **Hủy tải** rồi chọn lại.',
      'Mở tệp, so cột đầu, cột cuối và số dòng với phạm vi đã chọn.'
    ], 'Có tệp Excel theo đúng số cột và phạm vi dòng.', 'reports.export')
  ],
  '/bao-cao/lich-su-xe': [
    task('Tìm xe theo phạm vi quản lý', [
      'Lọc từ khu liên hợp đến đơn vị, nhóm và trạng thái. Bỏ điều kiện quá hẹp nếu xe đã chuyển đơn vị.',
      'Mở **Xe cần tra cứu**, gõ mã và chọn đúng xe. Hoặc mở **Danh sách xe** và chọn nhanh một dòng.',
      'Kiểm tra lại mã xe trên phần thông tin trước khi đọc lịch sử.'
    ], 'Dòng thời gian thuộc xe vừa chọn.'),
    task('Truy một sự kiện theo thời gian và nội dung', [
      'Chọn xe, nhập từ ngày và đến ngày bao gồm thời điểm nghi ngờ phát sinh.',
      'Chọn nhóm sự kiện và nhập từ khóa trong nội dung. Đổi thứ tự cũ nhất hoặc mới nhất để đọc diễn biến.',
      'Bấm **Xem chi tiết** trên sự kiện, đối chiếu thời điểm và nội dung với hai sự kiện liền kề. Xóa từ khóa để xem các sự kiện khác.'
    ], 'Có mốc phát sinh và chi tiết cần đối chiếu trong hồ sơ xe.')
  ],
  '/bao-cao/hieu-qua-van-hanh': [
    task('Đổi báo cáo và giới hạn phạm vi tính', [
      'Mở **Báo cáo đang chọn** và chọn một mã được cấp. Kiểm tra tên báo cáo sau khi chuyển.',
      'Chọn ngày, tuần, tháng, năm hoặc khoảng ngày. Với khoảng ngày, nhập theo thứ tự, tối đa 367 ngày và không vượt hôm nay.',
      'Lọc khu liên hợp, đơn vị, nhóm, loại xe và công việc theo các ô hiện có. Nếu trống, gỡ từng bộ lọc và chờ tính lại.'
    ], 'Đọc lại kỳ và phạm vi áp dụng trước khi so số liệu.'),
    report('BC01','Hiện trạng đội xe','Lọc nhóm và loại xe cần kiểm kê. Đọc tổng hồ sơ theo đơn vị.','So các nhóm tình trạng trong cùng đơn vị rồi đổi sang đơn vị cần đối chiếu.','Khoanh được nhóm xe cần rà hồ sơ.'),
    report('BC02','Sử dụng xe','Chọn kỳ cần so. Đọc số xe và thời gian sử dụng trong cùng đơn vị.','Giữ nguyên bộ lọc, đổi kỳ và so cùng chỉ tiêu. Kiểm tra số ngày từng kỳ trước khi kết luận.','Tìm được đơn vị và kỳ có mức sử dụng thay đổi.'),
    report('BC03','Năng suất','Chọn công việc để tách sản lượng theo cùng đơn vị tính. Đọc tổng hợp năng suất.','Xuống phần chi tiết theo xe và tài xế, so thời gian thực hiện và sản lượng của từng cặp.','Xác định xe và người thực hiện cần kiểm tra lại.'),
    report('BC04','Nhiên liệu','Chọn loại xe và công việc. Đọc khối lượng vận hành cùng đơn vị giờ hoặc km.','So số lít và định mức ở cùng phạm vi. Tách các dòng thiếu căn cứ định mức khi đối chiếu.','Ghi lại nhóm xe, kỳ và số liệu cần rà.'),
    report('BC05','Tiến độ công việc','Lọc công việc và đơn vị thực hiện. Xác định khối lượng kế hoạch và phần đã làm.','So phần còn lại với thời hạn. Khi đổi kỳ, kiểm tra lại số trong kỳ và lũy kế.','Tìm được đầu việc cần đôn đốc.'),
    report('BC06','Ngoại lệ và kiểm tra','Đọc bảng ngoại lệ theo đơn vị. Xác định nhóm và số trường hợp còn phải xử lý.','So với bảng kiểm tra hiện trường cùng kỳ. Kiểm tra từng nhóm riêng trước khi tổng hợp.','Tách được số ngoại lệ và số lượt kiểm tra.'),
    report('BC07','Tuân thủ nhập liệu','Chọn đơn vị, rà số lượt phải nhập, đã nhập và còn thiếu hoặc trễ.','Đọc phần đầu mối cùng đơn vị và so ngày phát sinh trước khi nhắc.','Xác định đơn vị và đầu mối cần theo dõi.'),
    task('Xem xe theo ngày trong BC07', ['Chọn **BC07** và tìm đơn vị trong bảng tuân thủ.', 'Đặt **Ngày xem xe** trong kỳ, chọn **Xem ngày**.', 'So mã xe và tình trạng nhật ký với lượt cần nhập. Đổi ngày để rà tiếp.'], 'Có danh sách xe cần đối chiếu cho ngày đã chọn.', 'diaryCompliance.view'),
    task('Nhắc đầu mối đơn vị trong BC07', ['Chọn **BC07**, kiểm tra ngày, đơn vị và số lượt còn thiếu.', 'Chọn đơn vị cần nhắc. Đọc lại đầu mối nhận trước khi bấm **Nhắc đầu mối đơn vị đã chọn**.', 'Kiểm tra thông báo trả về. Nếu đơn vị đã được nhắc trong ngày, theo dõi kết quả cập nhật thay vì gửi lặp.'], 'Mỗi đơn vị được nhắc một lần trong ngày.', () => allowed('diaryCompliance') && allowed('diaryCompliance','create')),
    report('BC08','Phân bổ và mượn xe','Đọc tổng hợp quyết định rồi xem phần nhu cầu và số đã đáp ứng.','Đối chiếu giao nhận, điều chuyển với bảng mượn và trả xe. Tách lượt mượn tạm khỏi lượt thay đổi đơn vị.','Biết nhu cầu nào còn thiếu xe và số lượt mượn trả.'),
    report('BC09','Báo cáo tháng','Chọn tháng và phạm vi cần tổng hợp. Đọc bảng tổng hợp quản trị.','Đối chiếu với phần xe theo từng ngày, xác định ngày làm thay đổi tổng kỳ.','Có số tổng và ngày cần kiểm tra lại.'),
    report('BC10','GPS và hành trình','Kiểm tra phạm vi xe và thời gian trong phần GPS. Tìm xe cần đối chiếu.','So số liệu hành trình theo cùng khoảng thời gian, lưu ý các đoạn thiếu tín hiệu.','Ghi lại xe và khung giờ cần kiểm tra.'),
    task('Xuất báo cáo đã lọc ra Excel', ['Chọn báo cáo có nút xuất. Riêng BC10 không có nút xuất chung này.', 'Kiểm tra kỳ và các bộ lọc, chờ tải xong rồi chọn **Xuất Excel**.', 'Mở tệp, rà trang phạm vi và định nghĩa cùng các trang chi tiết tương ứng.'], 'Tệp chứa báo cáo đã chọn trong phạm vi được cấp.', () => allowed('operationalReports','export') || allowed('diaryCompliance','export'))
  ]
};
