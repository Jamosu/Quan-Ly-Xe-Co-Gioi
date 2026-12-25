import { allowed, group, task, Topics, user } from './task';

export const borrowing: Topics = {
  '/doi-xe/tiep-nhan': [
    task('Mở yêu cầu mượn xe từ thông báo', [
      'Khi hộp thông báo mượn xe hiện ra, đọc mã phiếu, thông tin xe và đơn vị yêu cầu.',
      'Chọn **Xem phiếu** để mở đúng hồ sơ. Nếu chưa xử lý ngay, chọn **Đóng** để ẩn thông báo. Đóng thông báo không từ chối phiếu.',
      'Bấm **+** kèm số trong ngoặc ở đầu bảng để xem tất cả thông báo. Bấm **−** để ẩn bảng. Bấm **+** bên trái chuông để mở lại. Trình duyệt ghi nhớ lựa chọn theo tài khoản. Thao tác ẩn giữ nguyên số thông báo chưa đọc.',
      'Trong chi tiết, kiểm tra thời gian, đơn vị mượn và bước đang chờ. Nếu đã đóng thông báo, tìm lại mã phiếu trong danh sách.'
    ], 'Mở xem phiếu chưa phải là đồng ý cho mượn. Kiểm tra phần xác nhận của đơn vị trước khi xử lý.'),
    task('Tìm phiếu cần xử lý và kiểm tra quá hạn', [
      'Mặc định hiển thị cả năm hiện tại. Chọn **Năm mượn** hoặc chỉnh **Từ ngày**, **Đến ngày**. Bấm **Đặt lại** để về năm hiện tại và xóa các điều kiện lọc. Phiếu có khoảng mượn giao với kỳ lọc cũng được tính.',
      'Mở **Bộ lọc nâng cao**, lọc bên cho mượn, bên mượn, xe hoặc người lập. Chọn **Chờ tôi / đơn vị xử lý** hoặc **Đã quá hạn**.',
      'Bấm dòng hoặc biểu tượng mắt. So thời hạn, **Bước xử lý** và **Lịch sử xác nhận**. Các nút trong **Xác nhận của tôi / đơn vị** tùy bên tham gia và bước hiện tại.'
    ], 'Phiếu đã duyệt vẫn có thể chưa bàn giao. Kiểm tra trạng thái phiếu trước khi sử dụng xe.'),
    task('Lập phiếu mượn ngắn hạn hoặc dài hạn', [
      'Chọn **Lập phiếu mượn Xe/MMTB**. Chọn đơn vị cho mượn và đơn vị mượn khác nhau trong cùng khu liên hợp.',
      'Chọn xe của bên cho mượn. Nhập **Từ ngày**, **Đến ngày**, **Mục đích và lý do mượn xe**.',
      'Đọc phân loại trên biểu mẫu. Tính cả ngày đầu và cuối. Ví dụ mượn từ ngày 1 đến ngày 7 là 7 ngày, đến ngày 8 là dài hạn. Trường hợp mượn lại trong vòng một tháng được xử lý theo diện dài hạn.',
      'Nếu hiện **Biên bản bàn giao khi mượn lại**, kiểm tra các mã được báo và gắn liên kết HTTPS đến biên bản có thời gian hoàn trả và tình trạng xe. Bổ sung chứng từ theo yêu cầu.',
      'Bấm **Lưu và gửi đề nghị**. Mở lại phiếu và kiểm tra bên cho mượn, mã xe, thời hạn.'
    ], 'Phiếu chờ đơn vị cho mượn đồng ý. Mượn dài hạn có thêm bước kiểm tra hồ sơ trước khi giao.', () => allowed('borrowing','create') && ['SUPER_ADMIN','FARM_MANAGER'].includes(user()?.role || '')),
    task('Xác nhận cho mượn', [
      'Tổ cơ giới bên cho mượn (A04) mở phiếu, kiểm tra xe và thời gian mượn.',
      'Bấm **Xác nhận cho mượn** ở góc dưới bên phải phiếu.',
      'Đối chiếu mã phiếu và xe trong cửa sổ mới, bấm **Xác nhận** để đồng ý, không cần nhập lý do. Phiếu dài hạn chuyển đến Ban Cơ giới kiểm tra hồ sơ. Phiếu ngắn hạn thông thường chuyển sang chờ bàn giao.'
    ], 'Chỉ xác nhận khi đơn vị có thể cho mượn xe.', 'borrowing.confirm'),
    task('Duyệt nhanh hoặc trả hồ sơ', [
      'Lọc phiếu chờ mình, mở chi tiết để kiểm tra hai đơn vị, xe, hạn và mục đích. Sau khi bên cho mượn đồng ý, A02 hoặc A03 chọn **Duyệt hồ sơ** bên phải nút **Đóng** để mở phần xác nhận.',
      'Đối chiếu chứng từ rồi chọn **Xác nhận duyệt**. Nếu cần bổ sung, chọn **Trả lại hồ sơ**, nhập lý do, bấm **Tiếp tục** rồi **Xác nhận trả hồ sơ**.',
      'Nếu dòng có **Duyệt nhanh**, mở popup, kiểm tra thông tin rồi bấm **Duyệt phiếu**.'
    ], 'Xem lại bước tiếp theo ở lịch sử xác nhận. Trả hồ sơ cho phép bổ sung.', 'borrowing.approve'),
    task('Đề nghị đổi xe hoặc thời gian khi duyệt', ['Trong phiếu đang xét, chọn **Đề nghị điều chỉnh khi duyệt**.', 'Giữ xe hiện tại hoặc chọn xe thay thế. Nhập thời gian mới và biên bản hiện trạng nếu được yêu cầu.', 'Ghi lý do và bấm **Ghi nhận**. Theo dõi xác nhận của cả hai bên trong lịch sử phương án.'], 'Nếu phương án bị từ chối, kiểm tra phương án gốc trước khi xử lý tiếp.', () => allowed('borrowing','approve') && (group() === 'A02' || user()?.role === 'SUPER_ADMIN')),
    task('Phản hồi phương án điều chỉnh', ['Mở **Lịch sử phương án mượn**. So xe và ngày cũ với đề nghị mới.', 'Chọn xác nhận hoặc từ chối điều chỉnh theo đúng bên của đơn vị mình.', 'Nhập nội dung, bấm **Ghi nhận**, kiểm tra phản hồi của bên còn lại.'], 'Đọc phương án đã duyệt trước khi giao xe.', 'borrowing.confirm'),
    task('Từ chối phiếu hoặc gia hạn', ['Mở phiếu và kiểm tra đang xét lượt mượn hay gia hạn.', 'Với phiếu mượn, chọn **Từ chối**, nhập lý do, bấm **Tiếp tục**, kiểm tra lại rồi bấm **Xác nhận từ chối**.', 'Với gia hạn, chọn **Từ chối gia hạn**, nhập lý do và bấm **Ghi nhận**.'], 'Từ chối gia hạn giữ hạn trả đang có hiệu lực.', 'borrowing.cancel'),
    task('Bàn giao và nhận xe', [
      'Khi phiếu chờ bàn giao, bên cho mượn chọn **Xác nhận bàn giao**. Ghi hiện trạng, loại và chỉ số đồng hồ, nhiên liệu, phụ kiện. Ghi đúng cả số 0.',
      'Bổ sung minh chứng tại **Tài liệu**, nhập nội dung xác nhận rồi bấm **Ghi nhận**.',
      'Bên mượn mở phiếu chờ nhận, đối chiếu xe thực tế với thông tin đã giao. Nếu đúng, chọn **Đã nhận xe**, nhập xác nhận và ghi nhận.'
    ], 'Kiểm tra trạng thái **Đang mượn** và ngày phải trả trước khi sử dụng xe.', 'borrowing.confirm'),
    task('Gia hạn hoặc gửi bổ sung hồ sơ', ['Mở phiếu đang mượn → **Đề nghị gia hạn**. So hạn hiện hành và nhập hạn đề nghị mới.', 'Gắn chứng từ cần thiết, nhập lý do và bấm **Ghi nhận**.', 'Nếu bị trả hồ sơ, đọc ghi chú rồi chọn **Gửi hồ sơ bổ sung** hoặc **Gửi bổ sung hồ sơ gia hạn**. Cập nhật chứng từ trước khi gửi lại.'], 'Hạn cũ còn hiệu lực trong lúc chờ xác nhận. Báo trả xe có thể hủy đề nghị gia hạn đang chờ.', 'borrowing.create'),
    task('Duyệt gia hạn', ['Mở **Đề nghị gia hạn**, so hạn cũ và hạn đề nghị với hồ sơ.', 'Nếu còn thiếu, chọn **Trả hồ sơ gia hạn** và ghi rõ phần thiếu. Nếu hợp lệ chọn **Duyệt gia hạn**.', 'Nhập xác nhận và bấm **Ghi nhận**.'], 'Kiểm tra hạn trả trên phiếu sau khi duyệt.', 'borrowing.approve'),
    task('Hoàn trả và đóng phiếu', [
      'Bên mượn chọn **Hoàn trả xe**. Ghi hiện trạng, đồng hồ, nhiên liệu, phụ kiện và chứng từ trả. Nhập xác nhận và bấm **Ghi nhận**.',
      'Bên cho mượn mở phiếu chờ xác nhận. So hai cột **Khi giao** và **Khi trả**. Nếu có khác biệt chưa xử lý, chọn **Ghi sai khác khi nhận lại** và mô tả cụ thể.',
      'Khi không còn sai khác, chọn **Xác nhận hoàn trả và đóng phiếu**, đánh dấu đã kiểm tra hiện trạng, nhập nội dung và ghi nhận. Nếu phiếu chờ đóng riêng, chọn **Xác nhận đóng phiếu**.'
    ], 'Kiểm tra trạng thái **Đã đóng phiếu** và thời gian trả.', 'borrowing.confirm'),
    task('Giải trình sai khác khi trả xe', ['Đọc sai khác do bên cho mượn ghi nhận. Đối chiếu biên bản giao và trả.', 'Chọn **Giải trình sai khác**, ghi nguyên nhân từng chênh lệch và bổ sung chứng từ.', 'Bấm **Ghi nhận** rồi kiểm tra lịch sử xác nhận.'], 'Chờ đánh giá trách nhiệm trước khi đóng phiếu.', 'borrowing.confirm'),
    task('Xác định trách nhiệm và xử lý sai khác', ['Mở phiếu có sai khác, xem hiện trạng hai thời điểm và giải trình.', 'Chọn **Xác định trách nhiệm và xử lý**. Nhập trách nhiệm và hướng xử lý theo kết quả đối chiếu.', 'Ghi nội dung xác nhận, bấm **Ghi nhận** và kiểm tra lại trạng thái sai khác.'], 'Bên nhận lại xe kiểm tra trước khi đóng phiếu.', 'borrowing.approve')
  ],
  '/xuong-btsc/theo-doi': [
    task('Theo dõi phiếu của xưởng', ['Chọn **Sửa chữa** hoặc **Bảo dưỡng** để lọc theo nghiệp vụ.', 'Tìm mã xe hoặc mã phiếu. Đối chiếu xưởng, tiến độ và giờ dự kiến.', 'Chọn **Đã bàn giao** để kiểm tra thời gian hoàn thành và kết quả.'], 'Xưởng cập nhật phiếu trên phần mềm sửa chữa. Cơ giới tự tải lại danh sách sau mỗi 15 giây.'),
  ],
  '/xuong-btsc/dang-kiem': [
    task('Tìm xe cần đăng kiểm', ['Mở bộ lọc, đặt **Khoảng theo dõi sắp hết hạn** theo số ngày cần chuẩn bị.', 'Chọn **Tới hạn / Quá hạn**, **Sắp hết hạn** hoặc **Chưa có thời hạn**. Nhập biển số, mã tài sản hoặc đơn vị.', 'Mở hồ sơ và đối chiếu ngày kiểm định, hạn kiểm định, lịch dự kiến cùng chứng từ.'], 'Xe chưa có hạn cần kiểm tra hồ sơ trước khi kết luận quá hạn.'),
    task('Gắn hoặc cập nhật đăng kiểm', ['Chọn **Gắn đăng kiểm** nếu chưa gắn hoặc **Cập nhật đăng kiểm** với hồ sơ đã có.', 'Chọn loại đăng kiểm/kiểm định. Nhập ngày kiểm định, hạn sau ngày kiểm định và lịch dự kiến tiếp theo.', 'Dán liên kết HTTPS của chứng từ đã chia sẻ quyền xem. Bấm **Lưu đăng kiểm** rồi tìm lại xe.'], 'Kiểm tra hạn mới và thẻ cảnh báo tương ứng.', () => !['A04','A06'].includes(group() || '') && allowed('inspection','edit'))
  ]
};
