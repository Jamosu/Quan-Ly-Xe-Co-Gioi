import { allowed, group, task, Topics, user } from './task';

const assign = () => allowed('workAssignments','create');
export const work: Topics = {
  '/ke-hoach-xi-nghiep': [
    task('Cách 1 · Lập kế hoạch bằng Excel', [
      'Bấm **Tạo kế hoạch**. Ở **Cách tạo**, chọn **Upload Excel mẫu**. Nhập tên dễ tìm, ví dụ “Cày đất khu A – tuần 2”.',
      'Chọn **Đơn vị lập và thực hiện** rồi bấm **Tải file mẫu**. Dùng mẫu của đúng đơn vị để tra vị trí.',
      'Trong mẫu Excel, chọn nhóm ở **C1** hoặc gõ từ khóa ở **F1** rồi nhấn Enter. Ví dụ, gõ “chon” để tìm “Chôn trụ điện”. Chọn hạng mục tại cột B từ dòng 4.',
      'Điền mỗi hạng mục một dòng. Nhập ngày bắt đầu, ngày hoàn thành, công việc, vị trí, ĐVT, khối lượng và ghi chú nếu cần. Giữ nguyên tiêu đề của mẫu.',
      'Lưu dạng **.xlsx** tối đa 10 MB. Tại **Tệp kế hoạch**, chọn tệp. Hệ thống chỉ lưu nháp dữ liệu hợp lệ, không lưu tệp nguồn.',
      'Nếu có ô báo lỗi, đối chiếu số dòng Excel, sửa ngày, công việc hoặc vị trí đang bị đánh dấu. Bấm **Kiểm tra và lưu lại** khi nút xuất hiện. Nếu vị trí thực sự mới, kiểm tra tên trước khi **Xác nhận lưu và gửi đề xuất**.'
    ], 'Mở lại mã kế hoạch vừa lưu để đối chiếu số dòng. Bản nháp còn phải chạy và được xác nhận trước khi giao việc.', 'workPlans.create', 'plan-excel'),
    task('Cách 2 · Nhập bảng thủ công hoặc dán nhiều dòng', [
      'Chọn **Tạo kế hoạch → Cách tạo → Nhập bảng thủ công**. Nhập tên và chọn đơn vị trước khi điền vị trí. Đổi đơn vị sẽ xóa vị trí đã chọn.',
      'Bấm ô **Ngày bắt đầu**. Nhập theo dd/mm/yyyy. Ngày hoàn thành phải bằng hoặc sau ngày bắt đầu.',
      'Mở **Hạng mục công việc**, chọn nhóm bên trái rồi chọn công việc bên phải. Gõ mã hoặc tên có dấu hay không dấu để xem ngay kết quả. Ví dụ, gõ “chon” để tìm “Chôn trụ điện”. Chọn nhóm khác bên trái để xem thêm kết quả. Chọn đúng lô/thửa trong **Vị trí**, kiểm tra ĐVT và nhập khối lượng dự kiến.',
      'Dùng Tab để sang ô kế. Bấm **Thêm dòng** hoặc **Thêm 10 dòng**. Nếu đã có Excel, sao chép vùng dữ liệu theo thứ tự cột rồi dán tại ô đầu tiên.',
      'Kiểm tra các ô báo lỗi và bấm **Lưu kế hoạch**. Không đóng trang khi đang lưu.'
    ], 'Trang chi tiết mở với mã kế hoạch. Kiểm tra lại đơn vị, thời hạn và khối lượng từng hạng mục.', 'workPlans.create', 'plan'),
    task('Sửa bản nháp và chạy kế hoạch', [
      'Tìm theo **Tên kế hoạch**. Chọn dòng còn cho sửa hoặc vừa bị trả. Đọc **Lý do trả về** nếu có.',
      'Bấm **Sửa**, bổ sung ít nhất một hạng mục có công việc danh mục, ngày, vị trí và khối lượng. Lưu lại thay đổi.',
      'Đối chiếu từng dòng rồi bấm **Chạy kế hoạch** tại dòng hoặc trong chi tiết. Nếu nút bị khóa, kiểm tra hạng mục trống hoặc chưa khớp danh mục.'
    ], 'Kiểm tra thông báo đã gửi Trưởng cơ giới và trạng thái **Chờ xác nhận**. Không tạo thêm kế hoạch cho cùng nội dung.', 'workPlans.edit'),
    task('Xác nhận hoặc trả kế hoạch về chỉnh sửa', [
      'Chọn **Chờ xác nhận** rồi mở đúng kế hoạch được giao xét. Hai nút xử lý chỉ có khi bạn là người được xét kế hoạch này.',
      'So sánh **Đơn vị thực hiện**, hạng mục, lịch, vị trí, ĐVT và khối lượng với tệp nguồn nếu có.',
      'Nếu sai, bấm **Trả về chỉnh sửa**, nhập rõ dòng sai và nội dung cần sửa, sau đó bấm **Trả về chỉnh sửa** trong hộp thoại.',
      'Nếu đúng, bấm **Xác nhận kế hoạch**. Đợi thông báo các hạng mục đã sẵn sàng phân công.'
    ], 'Kế hoạch bị trả về cho phép người lập sửa và chạy lại. Kế hoạch đã xác nhận có thể dùng để giao việc.', 'workPlans.edit'),
    task('Kiểm tra nghiệm thu và tải dữ liệu kế hoạch', [
      'Lọc theo năm, đơn vị và tên. Mở **Chi tiết kế hoạch đơn vị** và kiểm tra đúng ID.',
      'Đọc **Khối lượng** và **Lũy kế đã duyệt** theo từng hạng mục. Đối chiếu lượt giao việc trước khi kết luận còn thiếu khối lượng.',
      'Dùng **Tải file nguồn** để xem tệp đã nhập nếu có. Với kế hoạch sẵn sàng, chọn **Tải dữ liệu kế hoạch** để lấy tệp giao việc.'
    ], 'Tệp nguồn dùng để đối chiếu. Tệp dữ liệu kế hoạch có các dòng phục vụ phân công.'),
  ],
  '/giao-cong-viec': [
    task('Giao từ kế hoạch đã xác nhận', [
      'Mở **Kế hoạch đơn vị** và tìm kế hoạch đã xác nhận thuộc đơn vị mình. Mở chi tiết rồi bấm **Giao việc**. Nếu không thấy nút, kiểm tra còn đợt mở và còn khối lượng hay không.',
      'Trong **Giao công việc theo kế hoạch**, chọn hạng mục ở **Nội dung giao**. Kiểm tra lô/thửa và đơn vị của dòng.',
      'Nhập ngày, giờ bắt đầu và giờ kết thúc trong cùng ngày. Đợi hệ thống kiểm tra lịch trống rồi chọn xe, thiết bị gắn/kéo nếu có, tài xế và đội trưởng.',
      'Nhập khối lượng, kiểm tra ĐVT, ghi chú. Bấm **Thêm dòng** nếu giao thêm việc. Sửa các khoảng giờ trùng xe hoặc trùng tài xế.',
      'Bấm **Lưu phân công**. Quay về bảng, đặt đúng ngày và tìm theo tên công việc.'
    ], 'Đối chiếu mã công việc, đợt và tài xế trong lịch giao. Việc mới chưa nhận nằm ở **Chờ tài xế nhận**.', () => assign() && allowed('workPlans')),
    task('Giao theo đợt và chia nhiều lượt trong ngày', [
      'Mở tab **Chưa phân công**. Tìm hạng mục cần giao, bấm **Giao việc** trên dòng hoặc **Giao theo đợt**.',
      'Chọn **Nội dung giao** của đợt đang mở, nhập ngày và giờ. Một lịch phải nằm trong một ngày và chỉ được lùi tối đa 7 ngày.',
      'Chọn xe còn trống, thiết bị kèm theo nếu có, tài xế, đội trưởng và đơn vị. Đối chiếu vị trí, khối lượng và ĐVT.',
      'Muốn chia ca, dùng nút sao chép dòng, sửa giờ kết thúc và kiểm tra giờ bắt đầu của lượt sau. Không giao cùng xe hoặc tài xế cho hai lịch chồng giờ.',
      'Bấm **Lưu phân công**, sau đó mở **Phân công trong kỳ** để kiểm tra từng lượt.'
    ], 'Từng lượt có thời gian và người nhận riêng. Nếu chưa có đợt phù hợp, kiểm tra đợt đã kết thúc hay đã đủ khối lượng.', assign, 'group-work'),
    task('Nhập Excel giao việc theo kế hoạch hoặc đợt', [
      'Lấy tệp từ **Tải dữ liệu kế hoạch** hoặc **Tải Excel giao việc** ở đợt. Giữ sheet **Giao công việc**, mã đợt và các tiêu đề cột.',
      'Điền các dòng phân công mới với ngày, giờ, xe, người vận hành, vị trí và khối lượng. Lưu thành **.xlsx**.',
      'Bấm **Nhập Excel giao việc**, chọn tệp trong popup. Hệ thống kiểm tra và lưu phân công hợp lệ. Không nhập lại cả tệp khi chưa xem kết quả.',
      'Nếu vị trí bị trùng, chọn đúng vị trí theo trang trại và đơn vị, bấm **Kiểm tra lại vị trí**. Chỉ bấm **Xác nhận lưu và gửi đề xuất** khi cần đề nghị vị trí mới.'
    ], 'So sánh các dòng **Đã lưu** với lịch. Sửa các dòng chưa được lưu theo kết quả kiểm tra.', assign, 'assignment-import'),
    task('Giao công việc phát sinh ngoài kế hoạch', [
      'Bấm **Công việc phát sinh**. Chọn **Ngày làm việc** ở đầu bảng. Dòng trống và dòng thêm mới nhận ngày này. Dòng đã nhập giữ nguyên ngày, có thể sửa riêng tại cột Ngày làm việc.',
      'Mở **Hạng mục công việc** hoặc **Mã công việc**. Chọn nhóm hoặc gõ mã, tên có dấu hay không dấu để hiện ngay kết quả bên phải. Chọn công việc để điền tên, mã và ĐVT.',
      'Bấm thẻ xe hoặc tài xế đã giao, chưa giao để xem lịch đã lưu của ngày đang chọn. Nhập giờ bắt đầu và giờ kết thúc từng dòng. Có thể giao thêm ca khác nếu không trùng giờ.',
      'Có thể nhập nhiều ngày trong cùng bảng và lưu một lần. Các dòng nhập dở chưa được tính vào thẻ.',
      'Chọn đơn vị, vị trí, Xe/MMTB, tài xế và đội trưởng. Kiểm tra ĐVT rồi nhập khối lượng giao và ghi chú.',
      'Dùng **Thêm dòng** hoặc sao chép để giao thêm lượt. Nếu dùng Excel, tải mẫu, chọn nhóm ở C1 hoặc gõ từ khóa ở F1 rồi nhấn Enter. Chọn mã ở cột F từ dòng 4. Dùng **Nhập Excel** để tải tệp lên.',
      'Bấm **Lưu phân công** cho các dòng nhập tay. Kiểm tra **Kết quả đã lưu** trước khi chọn **Nhập bảng mới**.'
    ], 'Đối chiếu ID công việc trong lịch. Phân công phát sinh vẫn cần nhật ký sau khi thực hiện.', assign, 'assign'),
    task('Điều chỉnh lịch, xe hoặc người được giao', [
      'Mở **Phân công trong kỳ**, lọc ngày và tìm đúng công việc. Chọn **Điều chỉnh phân công** trong Tác vụ khi dòng còn cho sửa.',
      'Đổi giờ trước khi chọn lại xe và tài xế. Kiểm tra nội dung, vị trí, đơn vị và thiết bị kéo theo.',
      'Bấm **Lưu điều chỉnh** và mở lại dòng để đối chiếu lịch mới.'
    ], 'Việc đã nhận, đang thực hiện, đã hoàn thành hoặc chỉ còn lịch sử không cho điều chỉnh tại đây.', 'workAssignments.edit'),
    task('Nhận việc hộ sau khi liên hệ tài xế', [
      'Mở **Chờ tài xế nhận** hoặc **Trễ nhận việc**. Kiểm tra lịch còn hiệu lực, xe và tên người nhận.',
      'Gọi điện xác nhận với tài xế. Chỉ khi tài xế đồng ý mới bấm **Nhận việc hộ**.',
      'Đọc lại công việc trong popup, đánh dấu **Tôi đã gọi điện và tài xế đồng ý nhận việc** rồi bấm **Xác nhận nhận hộ**.'
    ], 'Kiểm tra dấu nhận hộ trên dòng. Nếu tài xế chưa đồng ý, bấm Hủy.', () => user()?.role === 'FARM_MANAGER' && ['A04','A05'].includes(group() || '') && allowed('workAssignments','confirm')),
    task('Tìm việc trễ nhận và kiểm tra tiến độ', [
      'Chọn kỳ, đơn vị, nhập **Tên công việc** rồi xem số lượng ở từng tab.',
      'Mở **Chờ tài xế nhận** để kiểm tra thời gian bắt đầu. Việc chưa nhận trong 3 giờ đầu hiển thị vàng, đủ 3 giờ hiện đỏ ở **Trễ nhận việc**.',
      'Đối chiếu xe, người lái, lịch và trạng thái nhật ký. Chuyển sang **Đang thực hiện** hoặc **Hoàn thành** để kiểm tra sau khi xử lý.'
    ], 'Phân biệt trạng thái nhận việc với trạng thái nhật ký của cùng lượt.'),
    task('Chuyển từ lịch giao việc sang nhập nhật ký', [
      'Mở **Phân công trong kỳ**. Tìm ngày và mã công việc cần nhập, đối chiếu xe và người vận hành.',
      'Ở **Tác vụ**, bấm biểu tượng quyển sổ **Nhập nhật ký**. Chỉ nhập sau khi tài xế nhận hoặc đồng ý qua điện thoại và đã được nhận hộ. Khi xe dừng để bảo dưỡng, sửa chữa, chốt phần đã làm đến giờ dừng và giao phần còn lại bằng phân công mới.',
      'Trang **Nhập nhật ký hàng loạt** mở theo ngày, đơn vị và mã công việc đã chọn. Kiểm tra lại dòng trước khi điền số liệu thực tế.',
      'Đánh dấu dòng cần lưu, chọn nút lưu được phép và quay lại để kiểm tra trạng thái nhật ký.'
    ], 'Nếu chưa thấy nút, kiểm tra ngày làm việc, tình trạng đợt và hiệu lực lịch.', 'dailyReports.create'),
    task('Xếp tiếp phần việc chưa hoàn tất sang ngày sau', [
      'Rà ID đợt và phần đã làm trong ngày. Đối chiếu sản lượng được ghi nhận để tránh giao lại toàn bộ khối lượng.',
      'Chọn ngày cần giao tiếp. Từ **Chưa phân công**, mở **Giao theo đợt**, chọn lại hạng mục còn khối lượng trong **Nội dung giao**.',
      'Đặt giờ trong ngày mới, kiểm tra xe và tài xế còn trống, điền khối lượng cho lượt mới. Không kéo dài giờ kết thúc của lượt cũ qua ngày.',
      'Bấm **Lưu phân công**. Nếu đang ở màn hình **Tiếp tục công việc**, đối chiếu phần đã xác nhận của lần trước và bấm **Xác nhận giao tiếp**.'
    ], 'Tra từng ngày để kiểm tra hai lượt riêng và lũy kế của cùng đợt.', assign),
    task('Xuất lịch giao việc', ['Chọn khoảng ngày, đơn vị và danh sách việc đã giao. Tab **Chưa phân công** không có nút xuất lịch.', 'Kiểm tra các dòng sau lọc, bấm **Xuất Excel**.', 'Mở tệp, đối chiếu ngày, lịch, mã xe, người vận hành và trạng thái nhật ký.'], 'Nếu thiếu lượt, kiểm tra lại tab và khoảng ngày trước khi xuất lại.', () => allowed('workAssignments','export') && allowed('dailyReports')),
  ],
  '/giao-cong-viec/dot-cong-viec': [
    task('Giao việc từ kế hoạch chưa hoàn thành', [
      'Chọn **Tạo đợt công việc** để xem hạng mục còn khối lượng, kể cả đợt cũ ngoài khoảng ngày đang lọc.',
      'Tìm theo công việc, kế hoạch, đơn vị hoặc vị trí. Xem phần còn lại và bấm **Giao việc** trên đúng dòng.',
      'Đối chiếu **Tổng kế hoạch**, **Đã duyệt** và **Còn lại** dưới nội dung giao. Nhập **Khối lượng giao** cho lần này rồi lưu phân công.'
    ], 'Phân công tiếp trên đợt đã có để giữ lũy kế.', 'workAssignments.create', 'batch'),
    task('Tạo đợt trực tiếp', [
      'Chọn **Tạo đợt công việc** rồi **Tạo đợt ngoài kế hoạch**, chọn đơn vị tạo đợt và nhập tên. Để trống **Căn cứ kế hoạch** khi tạo trực tiếp.',
      'Chọn công việc danh mục, địa điểm thực hiện, thời gian dự kiến, khối lượng kế hoạch và ĐVT.',
      'Bấm **Lưu đợt công việc**, tìm lại bằng tên hoặc ID đợt.'
    ], 'Đợt mới chưa có phân công. Theo dõi phần còn lại trước khi chia việc.', 'workAssignments.create', 'batch'),
    task('Tạo đợt qua kế hoạch', ['Bấm **Nhập từ kế hoạch** để sang danh sách kế hoạch.', 'Tạo bằng Excel mẫu hoặc bảng thủ công. Kiểm tra từng hạng mục và gửi kế hoạch đi xác nhận.', 'Sau khi được xác nhận, quay lại **Đợt & Lũy kế**, tìm theo tên hoặc mã và so khớp cột **ID kế hoạch**.'], 'Mỗi đợt có căn cứ hạng mục để theo dõi tiến độ.', 'workPlans.create'),
    task('Đối chiếu lũy kế với nhật ký và tải Excel', [
      'Chọn năm, khoảng ngày hoặc đơn vị. Tìm đợt rồi bấm **Chi tiết lũy kế**.',
      'So sánh **Kế hoạch**, **Lũy kế đã duyệt** và **Phần còn lại**. Kiểm tra bảng công việc theo ID nhật ký, cột Đã cộng hoặc Chưa cộng.',
      'Quay lại danh sách. Dùng **Tải Excel danh sách đang lọc** cho nhiều đợt, hoặc **Tải Excel giao việc** tại một đợt mở còn khối lượng.'
    ], 'Nhật ký chờ duyệt chưa cộng vào lũy kế đã duyệt.'),
    task('Kết thúc hoặc mở lại đợt', [
      'Mở **Chi tiết lũy kế**. Kiểm tra phần còn lại và các lịch chưa làm sau ngày dự định chốt.',
      'Chọn **Ngày kết thúc thực tế**, nhập lý do và bấm **Kết thúc đợt**. Thao tác rút lịch chưa làm sau ngày chốt.',
      'Nếu cần tiếp tục, mở lại chi tiết đợt đã kết thúc, ghi lý do và bấm **Mở lại đợt**.'
    ], 'Kiểm tra trạng thái và lịch còn hiệu lực trước khi phân công tiếp.', 'workAssignments.edit'),
  ],
};
