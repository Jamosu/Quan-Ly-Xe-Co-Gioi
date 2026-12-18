import { allowed, task, Topics } from './task';

const createAccount = task('Tạo tài khoản từ hồ sơ nhân viên', [
  'Bấm **Tạo tài khoản**, chọn **Nhóm quyền**, tìm nhân viên bằng mã hoặc tên và chọn đúng hồ sơ có email hợp lệ.',
  'Kiểm tra mã nhân viên dùng đăng nhập và họ tên. Nếu không tìm thấy hồ sơ, đối chiếu thông tin trong danh mục nhân viên trước.',
  'Theo các ô hiện ra, chọn khu liên hợp, xí nghiệp và phạm vi xe. Với phạm vi cụ thể, chọn đúng khu vực hoặc đơn vị phụ trách.',
  'Nhập mật khẩu khởi tạo, kiểm tra lại phạm vi rồi bấm **Tạo tài khoản**. Nếu hệ thống báo thiếu dữ liệu, bổ sung ở chính ô được yêu cầu.',
  'Tìm lại tài khoản vừa tạo. Đọc nhóm quyền, đơn vị và trạng thái trước khi bàn giao.'
], 'Tài khoản gắn với nhân viên đã chọn. Tài xế xem việc và nhật ký của mình.', 'menuAdminUsers.create');

export const admin: Topics = {
  '/phan-quyen/nguoi-dung': [
    task('Tra tài khoản và phạm vi xe đang được cấp', [
      'Nhập tên đăng nhập, họ tên, email hoặc mã nhân viên. Thu hẹp theo nhóm quyền và trạng thái.',
      'Chọn **Xem tài khoản** ở đúng dòng. So mã nhân viên và tên đăng nhập trước khi đọc thông tin cấp quyền.',
      'Kiểm tra xí nghiệp và phạm vi cơ giới riêng. Nếu chỉ hiện theo hồ sơ nhân viên, đối chiếu đơn vị được gắn với hồ sơ.'
    ], 'Xác định đúng người, trạng thái và phạm vi dữ liệu.'),
    createAccount,
    task('Đổi nhóm hoặc giới hạn phạm vi của tài khoản', [
      'Bấm **Cập nhật nhóm quyền và phạm vi đơn vị** tại dòng tài khoản.',
      'Chọn nhóm cần gán và kiểm tra lại khu liên hợp, xí nghiệp. Chọn giữ nguyên phạm vi nếu chỉ đổi nhóm và biểu mẫu cho phép.',
      'Nếu đổi phạm vi, phân biệt **Toàn bộ đơn vị trong KLH đang được cấp** với **Chọn khu vực / đơn vị cụ thể**. Ở cách thứ hai, đánh dấu các đơn vị cần cấp.',
      'Đọc lại phạm vi, lưu rồi mở lại dòng vừa sửa. Đối chiếu cả nhóm lẫn đơn vị.'
    ], 'Nhóm quyết định thao tác được dùng, phạm vi giới hạn dữ liệu truy cập.', 'menuAdminUsers.assign'),
    task('Đặt lại mật khẩu cho một người dùng', [
      'Chọn **Xem tài khoản**. So tên đăng nhập với mã nhân viên cần hỗ trợ.',
      'Trong phần đổi mật khẩu, nhập mật khẩu mới rồi bấm nút cập nhật mật khẩu.',
      'Chờ thông báo đã cập nhật. Đóng thông tin tài khoản và bàn giao riêng cho đúng người.'
    ], 'Thao tác thay đổi mật khẩu của tài khoản đã mở.', 'menuAdminUsers.password'),
    task('Ngưng hoặc kích hoạt lại tài khoản', [
      'Tìm người dùng, đọc trạng thái hiện tại và kiểm tra đúng tên đăng nhập.',
      'Chọn **Ngưng hoạt động tài khoản** hoặc **Kích hoạt tài khoản** theo trạng thái.',
      'Đọc lại tên trong hộp xác nhận. Hủy nếu sai người, xác nhận nếu đúng. Lọc theo trạng thái mới để kiểm tra.'
    ], 'Trạng thái truy cập đổi trên dòng tài khoản, hồ sơ nhân viên được giữ lại.', 'menuAdminUsers.status')
  ],
  '/phan-quyen/nhom-quyen': [
    task('Tra quyền của nhóm và tài khoản được gán', [
      'Tìm mã hoặc tên nhóm. Chọn xem chi tiết nhóm và kiểm tra trạng thái.',
      'Trong ma trận, chọn phân hệ rồi nhập tên menu hoặc thao tác để tìm các ô được cấp.',
      'Đóng chi tiết, sang phần tài khoản và tìm người dùng. So nhóm, phạm vi và quyền cá nhân nếu có.'
    ], 'Phân biệt quyền chung của nhóm với trường hợp có tùy chỉnh riêng.'),
    task('Tạo nhóm và chọn quyền ban đầu', [
      'Chọn **Tạo nhóm quyền**, điền mã và tên nhóm, kiểm tra trạng thái.',
      'Chọn phân hệ cần cấp. Tìm menu bằng tên, bật quyền **Xem** và chọn từng thao tác cần dùng.',
      'Rà các quyền Xem đi kèm. Bỏ ô không cần, kiểm tra những dòng bị giới hạn theo nhóm.',
      'Bấm **Lưu nhóm quyền**, tìm lại mã vừa tạo và mở chi tiết kiểm tra các ô đã chọn.'
    ], 'Nhóm có trong danh sách. Kiểm tra tài khoản được gán riêng.', 'menuAdminGroups.create'),
    task('Sửa quyền xem trang và thao tác bên trong', [
      'Tìm nhóm, bấm **Chỉnh sửa**. Kiểm tra mã, tên và các tài khoản bị ảnh hưởng.',
      'Trong **Tìm menu hoặc thao tác**, gõ tên trang. Chọn quyền xem menu và các thao tác cần cấp trên phân hệ tương ứng.',
      'Khi dùng **Chọn theo thao tác trong phân hệ**, rà lại từng dòng trước khi lưu. Ô bị khóa có thông tin giới hạn đối tượng được cấp.',
      'Để bỏ quyền, bỏ chọn thao tác và kiểm tra quyền xem đi kèm. Xóa từ khóa để rà các dòng còn lại.',
      'Bấm **Lưu nhóm quyền**. Mở lại **Chỉnh sửa**, kiểm tra ô đã lưu và đối chiếu menu của tài khoản thuộc nhóm.'
    ], 'Hướng dẫn sử dụng cập nhật theo các trang và thao tác tài khoản được phép dùng sau khi tải lại quyền.', 'menuAdminGroups.edit'),
    task('Gán nhóm cho một tài khoản', [
      'Sang phần tài khoản, tìm theo tên hoặc mã. Chọn **Gán nhóm** đúng người.',
      'Chọn nhóm mới. Rà khu liên hợp, xí nghiệp và phạm vi xe. Chọn đơn vị cơ giới nếu biểu mẫu yêu cầu.',
      'Kiểm tra lựa chọn giữ nguyên phạm vi khi thay nhóm. Lưu, tìm lại người dùng và đọc cột nhóm quyền cùng phạm vi.'
    ], 'Thao tác chỉ gán nhóm cho người đang chọn.', () => allowed('menuAdminGroups','assign') || allowed('menuAdminUsers','assign')),
    task('Điều chỉnh quyền cá nhân', [
      'Tìm tài khoản đã gán nhóm. Nếu chưa gán, nút **Quyền cá nhân** chưa dùng được.',
      'Mở **Quyền cá nhân**, so đúng tên tài khoản, tìm phân hệ và thao tác cần điều chỉnh.',
      'Đánh dấu hoặc bỏ quyền cho riêng người này. Bấm **Lưu quyền cá nhân** và mở lại để kiểm tra.'
    ], 'Đối chiếu quyền riêng của tài khoản với quyền chung của nhóm.', 'menuAdminGroups.individual'),
    createAccount,
    task('Ngưng hoặc mở lại nhóm', [
      'Tìm nhóm và rà tài khoản thuộc nhóm trước khi thao tác.',
      'Chọn **Ngưng hoạt động nhóm quyền** hoặc **Kích hoạt nhóm quyền**.',
      'Kiểm tra thông tin xác nhận nếu hiện, sau đó tìm lại nhóm theo trạng thái mới.'
    ], 'Trạng thái áp dụng cho nhóm đã chọn và có thể ảnh hưởng nhiều người.', 'menuAdminGroups.status'),
    task('Xóa nhóm không còn dùng', [
      'Mở chi tiết nhóm và rà các tài khoản còn gán. Dừng nếu nhóm vẫn đang dùng.',
      'Ở dòng đúng mã nhóm, chọn **Xóa** và so tên trong hộp xác nhận.',
      'Chỉ xác nhận khi đúng nhóm. Nếu hệ thống báo còn ràng buộc, giữ nguyên và kiểm tra các liên kết được báo.'
    ], 'Tìm lại mã để kiểm tra kết quả. Xóa nhóm khác với tạm ngưng.', 'menuAdminGroups.delete'),
    task('Xuất danh sách để rà soát quyền', ['Chọn bảng cần rà và lọc nhóm hoặc tài khoản.', 'Kiểm tra số dòng rồi bấm **Xuất Excel** trên bảng.', 'Mở tệp và so các dòng với bộ lọc vừa dùng.'], 'Chỉ chia sẻ tệp quyền với người được phép nhận.', 'menuAdminGroups.export')
  ],
  '/phan-quyen/audit': [
    task('Tra ai đã thay đổi hồ sơ và lúc nào', [
      'Nhập đủ **Từ ngày giờ** và **Đến ngày giờ** theo giờ Việt Nam. Giờ bắt đầu phải trước hoặc bằng giờ kết thúc.',
      'Nhập họ tên hoặc tên đăng nhập, chọn loại thao tác và nhập từ khóa màn hình hoặc đối tượng cần tra.',
      'Bấm **Xem nhật ký**. Nếu không có dòng, bỏ từng điều kiện, mở rộng thời gian và bấm lại.',
      'Mở **Chi tiết**, đọc nhóm quyền khi thực hiện, đối tượng, nội dung và kết quả. Mở thông tin kỹ thuật nếu cần mã nhật ký và mã phản hồi.',
      'Dùng **Mở hồ sơ liên quan** khi có liên kết và quyền truy cập để đối chiếu dữ liệu hiện tại.'
    ], 'Ghi lại mã nhật ký và thời điểm để truy đúng lượt thay đổi.'),
    task('Tải nhật ký theo điều kiện ra CSV', ['Đặt khoảng giờ và người thực hiện. Bấm **Xem nhật ký**.', 'Rà kết quả, bấm **Tải nhật ký CSV** và chờ tải xong.', 'Mở tệp, kiểm tra khoảng giờ, người thực hiện và đối tượng.'], 'Tệp phục vụ tra soát theo điều kiện đã chọn.', 'menuAdminAudit.export'),
    task('Xem trước và xác nhận khôi phục', [
      'Mở chi tiết lượt thay đổi, so đúng mã đối tượng và thời gian. Chọn **Kiểm tra khôi phục** khi nút khả dụng.',
      'Đọc kết quả kiểm tra. Nếu không cho phép, xem lý do và dùng **Mở màn hình nghiệp vụ** để rà hồ sơ.',
      'Khi có bản xem trước, so từng trường **Hiện tại** với **Sau khi khôi phục**. Đóng nếu có thay đổi cần giữ.',
      'Chỉ bấm **Xác nhận khôi phục** khi đã kiểm tra. Ghi lại mã nhật ký mới do hệ thống trả về.'
    ], 'Mở lại hồ sơ và tra mã nhật ký mới để kiểm tra thay đổi sau khôi phục.', 'menuAdminAudit.restore')
  ]
};
