import { allowed, group, task, Topics, user } from './task';

const request = () => allowed('exceptionExplanations','create');
const inspect = () => request() && allowed('fieldInspections','create');
const review = () => group() === 'A03' && allowed('exceptionExplanations','approve');
const proxy = () => user()?.role === 'SUPER_ADMIN' && !user()?.permissionGroupId;
const reply = () => allowed('exceptionExplanations','edit');
const opensBook = () => allowed('reportWindows','create') && (user()?.role === 'SUPER_ADMIN' ||
  user()?.role === 'FARM_MANAGER' && ['A03','A04'].includes(group() || ''));

export const diary: Topics = {
  '/nhap-bao-cao-ngay': [
    task('Tìm nhật ký thiếu, trễ hoặc đã hoàn thành', [
      'Tìm theo tên công việc. Mở **Bộ lọc nâng cao** để chọn khoảng ngày, xe/MMTB, tài xế, đội trưởng quản lý, đơn vị hoặc trạng thái.',
      'Chọn **Chờ nhập nhật ký** để xem các lượt chưa hoàn tất. Chọn **Trễ nhật ký** để rà ngày quá hạn.',
      'Mở chi tiết, so ngày làm việc, mã xe, nhân sự và tình trạng nhập liệu. Chọn **Xem cả tháng** để bỏ giới hạn theo ngày khi nút này hiện.'
    ], 'Ghi lại ID nhật ký và ngày làm việc trước khi đối chiếu. Nhật ký bổ sung sau D+3 vẫn được ghi nhận trễ.'),
    task('Xem nhật ký còn thiếu từ thông báo khẩn', [
      'Đọc đơn vị và số lượt cần bổ sung trong thông báo nhật ký. Để xem lại sau, bấm **Đóng**.',
      'Chọn **Xem nhật ký còn thiếu** để tới danh sách đang cần nhập. Kiểm tra đơn vị và ngày trước khi chọn công việc.',
      'Đối chiếu xe, người thực hiện và số liệu thực tế. Sau khi nhập và lưu, quay lại danh sách để kiểm tra lượt còn thiếu.'
    ], 'Đóng thông báo chỉ ẩn lời nhắc, công việc vẫn cần nhật ký.', () => group() === 'A04' && allowed('dailyReports','create')),
    task('Tạo nhật ký theo lịch hoặc khi chưa giao việc', [
      'Lọc kỳ ở danh sách rồi bấm **Tạo nhật ký**. Kiểm tra **Tháng báo cáo** được chuyển sang và chọn **Đơn vị / Xí nghiệp**. Đổi đơn vị sẽ bỏ các dòng chưa lưu.',
      'Nhập ngày và tình trạng hoạt động. Ở **Công việc đã giao**, chọn lượt tương ứng. Nếu chưa giao việc, để trống ô này và chọn người vận hành thực tế.',
      'Chọn tên rồi chọn mã Xe/MMTB đúng chủng loại. Kiểm tra đội trưởng, hạng mục, thiết bị bổ sung, vị trí và ĐVT.',
      'Nhập giờ làm, đồng hồ đầu và cuối đúng loại giờ/km, khối lượng thực tế, thời gian ngừng và nhiên liệu nhận. Chỉ nhập 0 khi thực tế bằng 0. Nếu nhập bù, điền nguyên nhân.',
      'Kiểm tra tổng giờ/km và định mức tự tính. Hoàn tất dòng để nhập tiếp, tối đa 50 dòng/lượt. Bấm **Lưu nháp toàn bộ** nếu còn thiếu, hoặc **Lưu và tạo tiếp** để lưu nháp rồi nhập tiếp.'
    ], 'Kiểm tra số dòng đã lưu và ID nhật ký. Nếu kết quả chưa rõ, dùng **Thử lại lượt lưu** để gửi lại cùng yêu cầu.', 'dailyReports.create', 'daily'),
    task('Kiểm tra xe mượn khi không chọn được xe trên nhật ký', [
      'Kiểm tra ngày làm việc và đơn vị đang nhập. Đối chiếu thời gian xe thuộc phạm vi sử dụng của đơn vị, nhất là ngày nhận hoặc trả xe mượn.',
      'Sau khi thông tin xe được cập nhật, quay lại biểu mẫu hoặc bấm làm mới ở đầu trang. Chờ danh sách xe của ngày này tải lại.',
      'Chọn lại **Công việc đã giao** và kiểm tra **Mã MMTB**. Nếu vẫn báo xe không còn khả dụng, ghi lại mã công việc, xe, đơn vị và ngày cần kiểm tra.'
    ], 'Chỉ nhập tiếp khi tìm thấy đúng xe. Không chọn xe khác để thay thế số liệu.', 'dailyReports.create'),
    task('Lưu nhiều dòng trên điện thoại và thử lại khi mất kết nối', [
      'Mở **Tạo nhật ký**, chọn đơn vị và dòng trong **Dòng đang nhập**. Điền đủ các ô cần thiết của dòng đầu trước khi thêm dòng tiếp theo.',
      'Đổi dòng để kiểm tra mã xe, ngày và các số đo trước khi bấm **Lưu nháp toàn bộ**. Nếu muốn tiếp tục một bảng khác, dùng **Lưu và tạo tiếp**.',
      'Khi thấy thông báo lượt lưu chưa có kết quả chắc chắn, giữ nguyên bảng và dùng **Thử lại lượt lưu**. Không nhập lại bằng một bảng mới.',
      'Chờ thông báo trả về, ghi số dòng và các mã đã lưu rồi kiểm tra danh sách.'
    ], 'Các dòng đã lưu có mã nhật ký để đối chiếu, tránh gửi trùng khi mạng gián đoạn.', 'dailyReports.create'),
    task('Lưu hoàn thành nhật ký', [
      'Tại **Tạo nhật ký**, kiểm tra tất cả dòng có dữ liệu. So giờ làm, giờ ngừng, đồng hồ, sản lượng và số lít thực nhận với chứng từ.',
      'Sửa ô báo lỗi và xử lý cảnh báo trùng trước khi bấm **Lưu hoàn thành toàn bộ**.',
      'Quay lại danh sách, chọn **Hoàn thành** và tìm theo ngày, xe hoặc tên công việc.'
    ], 'Dòng hoàn thành được ghi vào sổ. Muốn sửa dòng đã khóa cần được mở sổ trước.', () => group() !== 'A05' && allowed('dailyReports','create')),
    task('Nhập từ tệp Excel nhật ký', [
      'Chọn kỳ cần nhập, bấm **Tạo nhật ký**, kiểm tra tháng và chọn đơn vị. Lưu các dòng tay đang làm trước khi chuyển sang Excel.',
      'Chọn **Tải mẫu Excel nhật ký**, nhập ngày dạng dd/mm/yyyy. Với vị trí trùng tên, chọn đúng lô/thửa kèm trang trại từ sheet Vị trí.',
      'Bấm **Nhập Excel**. Chọn đơn vị, tệp .xlsx hoặc .xls và sheet báo cáo nếu được hỏi. Mỗi tệp tối đa 10 MB. Chỉ dữ liệu hợp lệ được lưu nháp, không lưu tệp.',
      'Đối chiếu số dòng lỗi. Chọn lại vị trí có sẵn hoặc bấm **Xác nhận lưu và gửi đề xuất** nếu là vị trí mới.'
    ], 'Tìm nhật ký vừa nhập trong danh sách và kiểm tra trước khi hoàn tất. Không nhập lại các dòng đã lưu.', 'dailyReports.create'),
    task('Nhập hàng loạt và khai báo xe nghỉ', [
      'Lọc ngày, đơn vị rồi bấm **Nhập nhật ký**. Trang hàng loạt liệt kê các việc chờ nhập.',
      'Với lượt có việc, nhập khối lượng thực tế, giờ ngừng và nhiên liệu nhận. Điền đủ cặp đồng hồ với đầu nhỏ hơn cuối, hoặc để trống cả hai nếu chưa có.',
      'Với xe nghỉ, chọn **Thêm dòng xe nghỉ**, chọn mã xe, đội trưởng, tình trạng, thời gian nghỉ trên 0 đến 24 giờ, lý do và nhiên liệu thực nhận.',
      'Đánh dấu các dòng đã đủ số liệu. Bấm **Lưu toàn bộ** hoặc **Lưu nháp toàn bộ** theo nút được cấp. Nếu lỗi một dòng, sửa đúng dòng được đánh dấu.'
    ], 'Kiểm tra số dòng đã lưu. Nhóm A05 chỉ lưu nháp. Dòng xe nghỉ nhập nhầm có thể bỏ trước khi lưu.', 'dailyReports.create'),
    task('Chỉnh sửa số liệu nhật ký', [
      'Tìm nhật ký theo ngày làm việc và xe/MMTB. Trong **Tác vụ**, chọn **Chỉnh sửa nhật ký** trên dòng cho phép sửa.',
      'Đối chiếu xe, lịch và tình trạng. Chỉnh các ô sai, kiểm tra chỉ số đồng hồ và nhập lý do nếu biểu mẫu yêu cầu.',
      'Lưu nháp nếu cần đối chiếu tiếp hoặc dùng nút hoàn thành khi được phép. Mở lại nhật ký để kiểm tra.'
    ], 'Nếu nhật ký đã khóa, đề nghị người được cấp quyền mở sổ. Không tạo thêm dòng thay thế.', 'dailyReports.edit'),
    task('Mở sổ một dòng hoặc hàng loạt', [
      'Chọn thẻ **Hoàn thành**. Với một nhật ký công việc, chọn **Mở sổ nhật ký** ở Tác vụ.',
      'Với nhiều dòng, đánh dấu từng dòng hoặc **Chọn cả trang**. **Chọn tất cả theo bộ lọc** có thể gồm cả các trang khác.',
      'Chọn **Mở sổ đã chọn** hoặc **Mở sổ theo bộ lọc**. Đối chiếu ID, ngày, đơn vị và số bản ghi trên trang xác nhận.',
      'Điền **Lý do mở sổ** rồi bấm **Mở sổ**.'
    ], 'Kiểm tra số nhật ký được mở. Sau khi chỉnh sửa cần hoàn thành lại.', opensBook),
    task('Xuất bảng nhật ký', ['Giới hạn thời gian và đơn vị, chọn nhóm nhật ký cần lấy.', 'Kiểm tra ngày, mã xe và tình trạng trong bảng rồi bấm **Xuất Excel**.', 'Mở tệp, đối chiếu cột đồng hồ, giờ thực tế và giờ không hoạt động.'], 'Tổng giờ/km theo đồng hồ khác với giờ làm thực tế sau khi tính lịch và giờ nghỉ.', 'dailyReports.export')
  ],
  '/ngoai-le-van-hanh': [
    task('Tìm xe vượt hoặc dưới ngưỡng nhiên liệu', [
      'Chọn **Nhiên liệu theo tháng**, đặt tháng, xí nghiệp và mốc lũy kế cần đối chiếu.',
      'Chọn **Vượt ngưỡng**, **Dưới ngưỡng** hoặc **Chưa đủ dữ liệu**. Tìm xe rồi bấm **Xem căn cứ**.',
      'So tổng định mức và thực nhận từ nhật ký đã xác nhận. Ví dụ 110 lít nhận trên 100 lít định mức cho tỷ lệ 110%, chênh 10%.',
      'Mở **Lịch sử tháng** và chọn năm để đối chiếu các kỳ. Nếu định mức bằng 0, kiểm tra nguồn định mức trước.'
    ], 'Đọc cờ đánh giá theo ngưỡng đang áp dụng. Dưới ngưỡng là trường hợp cần xem xét định mức.'),
    task('Cấu hình ngưỡng cảnh báo theo khu liên hợp', [
      'Ở **Nhiên liệu theo tháng**, chọn **Cấu hình ngưỡng**. Kiểm tra đúng khu liên hợp được phép cấu hình.',
      'Nhập ngưỡng phần trăm không âm. Ví dụ 5% tương ứng khoảng 95% đến 105% của định mức.',
      'Ghi lý do thay đổi, bấm **Lưu cấu hình** rồi mở lại để kiểm tra.'
    ], 'Kết quả cảnh báo được cập nhật sau lượt đối chiếu nền.', 'workExceptions.edit'),
    task('Tra ngoại lệ xe, tài xế và mục đích bàn giao', [
      'Chọn **Nhật ký xe/MMTB**, **Nhật ký tài xế** hoặc **Sai mục đích bàn giao** theo việc cần rà.',
      'Lọc thời gian và đơn vị, tìm mã xe hoặc tài xế. Bấm **Xem căn cứ** trên dòng cần giải thích.',
      'Đọc ngày thiếu lịch, tình trạng xe, công việc, nhật ký đã xác nhận và biên bản bàn giao hiện có. So với ngày đối chiếu.'
    ], 'Phân biệt trường hợp chưa đủ căn cứ với ngoại lệ còn mở hoặc đã được bổ sung.'),
    task('Gom vi phạm D+3 và lập phiếu cho xí nghiệp', [
      'Mở **Nhật ký xe/MMTB → Lập yêu cầu giải trình D+3**. Từ một ngoại lệ quá hạn, có thể chọn **Xem căn cứ → Lập yêu cầu theo xí nghiệp**.',
      'Chọn **Xí nghiệp**. Đợi bảng đối chiếu xong rồi kiểm tra từng mã xe và ngày nhật ký quá hạn. Danh sách gom cả kỳ trước chưa có phiếu.',
      'Phân biệt dòng **Quá hạn · Đưa vào phiếu** với dòng đã có GT. Sửa **Nội dung yêu cầu**, kiểm tra **Hạn khắc phục**, bấm **Kiểm tra lại**.',
      'Đối chiếu số lượt trên nút **Lập 1 phiếu cho…** rồi bấm để tạo. Nếu không còn lượt cần lập thì không tạo thêm.'
    ], 'Mở số GT vừa lập để kiểm tra xí nghiệp, xe, ngày vi phạm và người nhận.', request),
    task('Lập biên bản từ ngoại lệ', ['Chọn đúng ngoại lệ và bấm **Xem căn cứ**.', 'Chọn **Lập biên bản kiểm tra**, kiểm tra xe và mã ngoại lệ được chuyển sang.', 'Nhập dữ kiện kiểm tra, phân loại, trách nhiệm và tài liệu rồi bấm **Lưu biên bản**.'], 'Mở lại biên bản để kiểm tra liên kết với ngoại lệ ban đầu.', inspect)
  ],
  '/kiem-tra-hien-truong': [
    task('Tra biên bản và xem lịch sử', ['Tìm mã xe, tên xe, đơn vị hoặc nội dung. Lọc **Phân loại** và **Trạng thái**.', 'Bấm biểu tượng mắt trong Tác vụ. Đọc thời gian, người lập, nội dung và trách nhiệm từng cấp.', 'Mở **Biên bản / ảnh** và đối chiếu **Lịch sử biên bản** với kết quả xử lý.'], 'Ghi lại số KT và trạng thái trước khi xử lý tiếp.'),
    task('Lập biên bản cho một hoặc nhiều xe', [
      'Bấm **Lập biên bản kiểm tra**. Ở **Xe/MMTB kiểm tra**, chọn xe đầu tiên. Dùng **Thêm xe cùng xí nghiệp** nếu có nhiều xe cùng nội dung.',
      'Chọn **Thời gian** và **Phân loại**, ghi rõ sự việc tại **Tóm tắt nội dung**.',
      'Mở **Trách nhiệm**, nhập thông tin trực tiếp và gián tiếp 1, 2 tương ứng. Mở **Tệp và ghi chú**, dán liên kết HTTPS của biên bản hoặc ảnh.',
      'Kiểm tra danh sách xe và bấm **Lưu biên bản**.'
    ], 'Tìm lại số KT, kiểm tra xe liên quan và phiếu giải trình được liên kết.', inspect),
    task('Nhập biên bản bằng Excel', ['Bấm **Nhập Excel → Tải mẫu Excel**. Xem **Hướng dẫn tệp** trước khi điền.', 'Điền mã MMTB, phân loại, thời gian, nội dung, người chịu trách nhiệm và liên kết HTTPS.', 'Chọn tệp Excel trên máy, tối đa 10 MB. Bấm **Nhập Excel** và kiểm tra kết quả.'], 'Đối chiếu số đã nhập, số bỏ qua và tra lại biên bản theo mã xe.', () => inspect() && allowed('fieldInspections','import')),
    task('Cập nhật biên bản đang theo dõi', ['Chọn **Đang theo dõi** và bấm bút sửa trên dòng KT.', 'Cập nhật nội dung, trách nhiệm hoặc tài liệu. Kiểm tra lại các xe cùng biên bản.', 'Bấm **Lưu biên bản** rồi mở chi tiết kiểm tra lịch sử.'], 'Biên bản đã đóng không còn nút sửa.', 'fieldInspections.edit'),
    task('Đánh giá và đóng biên bản', ['Kiểm tra tình trạng khắc phục và phiếu giải trình liên quan.', 'Nếu có **Đánh giá & đóng**, mở hộp thoại và ghi kết quả tại **Ghi chú đóng biên bản**.', 'Bấm **Xác nhận đóng biên bản** và tìm biên bản ở **Hoàn thành**.'], 'Biên bản gắn phiếu chung hoặc giải trình đang mở cần được xử lý qua phiếu liên quan.', 'fieldInspections.approve')
  ],
  '/giai-trinh-ngoai-le': [
    task('Mở phiếu GT từ thông báo nhật ký quá D+3', [
      'Đọc xí nghiệp và mã GT tại phần **Nhật ký quá D+3**. Kiểm tra đúng đơn vị trước khi mở.',
      'Nếu được giao giải trình, bấm **Giải trình ngay** để mở phiếu tương ứng. Khi chỉ có **Xem danh sách vi phạm**, mở để đọc chi tiết xe và ngày quá hạn.',
      'Đối chiếu các lượt cần bổ sung. Chọn **Đóng** nếu chưa xử lý ngay và tìm lại mã GT ở danh sách giải trình.'
    ], 'Mở hoặc đóng lời nhắc không thay đổi kết quả xử lý phiếu.', () => group() === 'A05' || group() === 'A04' && reply()),
    task('Tìm phiếu GT và xác định việc tiếp theo', [
      'Dùng **Tìm hồ sơ** theo mã xe, nội dung hoặc đơn vị. Lọc trạng thái và chuyển **Danh sách** hoặc **Kanban**.',
      'Mở số GT. Đọc **Nội dung yêu cầu**, hạn khắc phục, danh sách vi phạm và căn cứ hiện tại. Phiếu gộp có thể có nhiều xe hoặc nhiều ngày.',
      'Xem **Giải trình của xí nghiệp**, từng lần gửi và **Xác nhận của chuyên viên cơ giới**. Đọc **Lịch sử xử lý** để biết ai đã xử lý gần nhất.'
    ], 'Nếu phiếu tự động chưa có A04 nhận, kiểm tra phân công người nhận. Nút trả lời phụ thuộc người nhận và trạng thái phiếu.'),
    task('Lập yêu cầu từ hồ sơ nguồn', [
      'Mở ngoại lệ hoặc biên bản cần xử lý. Chọn **Giải trình** trên nguồn đó để xem phiếu liên quan.',
      'Nếu nguồn chưa có phiếu và hiện **Lập yêu cầu giải trình**, bấm nút này. Kiểm tra mã ngoại lệ hoặc số KT.',
      'Nhập yêu cầu cụ thể, nêu điểm cần giải thích và kết quả cần cung cấp. Chọn **Hạn khắc phục** nếu cần, sau đó bấm **Lập yêu cầu**.'
    ], 'Kiểm tra số GT và nguồn liên kết. Không lập lại khi nguồn đã có phiếu.', request),
    task('Soạn, lưu nháp và gửi giải trình', [
      'Mở phiếu đang chờ mình xử lý, bấm **Giải trình** hoặc **Tiếp tục nhập**. Với phiếu gộp, mở **Danh sách xe vi phạm trong phiếu** và đối chiếu từng xe, ngày vi phạm.',
      'Trong **Nguyên nhân**, ghi sự việc, thời gian và lý do. Trong **Kết quả khắc phục**, ghi việc đã thực hiện, ngày hoàn tất và căn cứ kiểm tra.',
      'Ví dụ với nhật ký trễ, ghi rõ xe nào, ngày nào chưa nhập, vì sao trễ và ID nhật ký đã bổ sung. Dán liên kết HTTPS vào **Minh chứng**, mỗi dòng một liên kết, tối đa 5 minh chứng. Cấp quyền xem cho người xử lý.',
      'Nếu chưa đủ thông tin, bấm **Lưu nháp**. Khi đã đủ hai trường nội dung, kiểm tra liên kết và bấm **Gửi giải trình**.'
    ], 'Phiếu đã gửi chờ chuyên viên cơ giới xác nhận. Lưu nháp chưa chuyển phiếu đi.', () => reply() && !proxy(), 'explain'),
    task('Ghi nhận hộ nội dung của xí nghiệp', [
      'Mở phiếu chờ giải trình hoặc cần bổ sung. Chọn **Ghi nhận hộ**.',
      'Nhập **Người cung cấp nội dung** và **Lý do ghi hộ**. Điền nguyên nhân, kết quả khắc phục và tối đa 5 liên kết minh chứng.',
      'Chọn **Lưu nháp** nếu chưa đủ căn cứ. Sau khi đối chiếu, bấm **Gửi giải trình**.'
    ], 'Kiểm tra thông tin ghi nhận hộ trong lần gửi vừa tạo.', () => reply() && proxy()),
    task('Bổ sung phiếu bị trả lại', [
      'Mở GT yêu cầu bổ sung. Đọc yêu cầu mới nhất của chuyên viên và xem lại lần gửi trước.',
      'Bấm **Bổ sung giải trình**. Sửa nguyên nhân và kết quả theo từng điểm còn thiếu. Kiểm tra lại các minh chứng giữ lại và liên kết bổ sung.',
      'Bấm **Gửi giải trình**. Mở lại phiếu để xem lần gửi mới.'
    ], 'Phiếu quay về chờ xác nhận. Lịch sử vẫn giữ lần giải trình trước.', () => reply() && !proxy()),
    task('Yêu cầu bổ sung hoặc xác nhận đóng sổ', [
      'Mở phiếu đã gửi và chọn **Xác nhận giải trình**. So sánh yêu cầu, từng vi phạm, căn cứ hiện tại và minh chứng.',
      'Nếu chưa đạt, ghi rõ điểm thiếu tại **Kết luận hoặc yêu cầu bổ sung**, bấm **Yêu cầu bổ sung**. Đợi xí nghiệp gửi lại.',
      'Nếu đạt, nhập kết luận. Với phiếu cần quyết định, chọn hướng xử lý và bổ sung biên bản đã ký. Chọn **Xác nhận và đóng sổ** khi đủ căn cứ.'
    ], 'Kiểm tra lịch sử, cảnh báo và biên bản liên quan. Khi A03 đóng sổ, hệ thống hoàn thành các biên bản liên kết của đơn vị.', review, 'explain-review'),
    task('Ra quyết định cho phiếu quá hạn có biên bản', [
      'Tại **Xác nhận giải trình**, nếu xuất hiện **Hướng xử lý**, kiểm tra toàn bộ xe trong phiếu.',
      'Với xe, chọn **Cho vận hành tiếp** hoặc **Thu hồi toàn bộ xe vi phạm**. Với vi phạm quản lý tài xế, chọn **Ghi nhận vi phạm quản lý tài xế**.',
      'Nhập kết luận, **Số biên bản** và đúng một liên kết HTTPS của biên bản đã ký.',
      'Kiểm tra lại hướng xử lý. Bấm **Xác nhận và đóng sổ** hoặc **Xác nhận và chờ thu hồi** theo quyết định.'
    ], 'Chờ thu hồi mới là bước quyết định. Cần lập phiếu và theo dõi giao nhận tiếp theo.', review),
    task('Theo dõi thu hồi theo quyết định riêng trên phiếu GT', [
      'Chỉ dùng bước này cho quyết định trên phiếu GT. Mở GT đang chờ thu hồi, bấm **Lập phiếu thu hồi**. Đối chiếu xí nghiệp giao và các xe chưa có phiếu còn hiệu lực.',
      'Chọn **Bãi tiếp nhận**, kiểm tra các xe rồi bấm **Lập phiếu thu hồi** trong popup.',
      'Mở **Tiến độ thu hồi** để kiểm tra từng phiếu đang giao nhận, đã nhận tại bãi hoặc đã trả phiếu.'
    ], 'Kiểm tra xe chưa nhận và phiếu bị trả trước khi lập tiếp.', () => review() && allowed('allocation','create') && allowed('menuAllocation'))
  ]
};
