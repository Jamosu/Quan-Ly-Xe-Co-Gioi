import { allowed, group, task, Topics, user } from './task';
import { isFleetAdmin } from '../../../../backend/src/permissions/permission-catalog';
import { isCatalogAdmin } from '../../config/fleetCatalogs';

function profiles(rental: boolean) {
  const key = rental ? 'rental' : 'fleet';
  const create = () => allowed(key,'create') && ['SUPER_ADMIN','DISPATCHER','FARM_MANAGER'].includes(user()?.role || '');
  return [
    task('Lọc xe và mở hồ sơ', [
      'Các nhóm thống kê mặc định thu gọn. Bấm **Hiện** bên phải tên nhóm để xem và chọn thẻ lọc. Bấm **Ẩn** để thu gọn lại.',
      'Gõ mã, biển số, tên xe hoặc đơn vị ở ô tìm kiếm.',
      'Mở **Bộ lọc nâng cao** để chọn nhóm xe, tình trạng vận hành hoặc hạn kiểm định.',
      'Bấm **Hiện tất cả** để xem thông tin kỹ thuật và nơi tập kết.',
      'Bấm biểu tượng mắt ở **Tác vụ**. Kiểm tra mã, đơn vị sử dụng, đồng hồ, hạn kiểm định và các thông tin hồ sơ.'
    ], 'Nếu không thấy xe, chọn **Đặt lại tất cả bộ lọc** và kiểm tra phạm vi trên thanh đầu trang.'),
    task(rental ? 'Thêm xe thuê và hợp đồng' : 'Thêm hồ sơ xe hoặc thiết bị', [
      'Tìm mã hoặc biển số trước để tránh tạo trùng. Chọn **Thêm Xe/MMTB** và nhập tên. Dùng phím mũi tên chọn gợi ý rồi nhấn Tab.',
      'Kiểm tra **Nhóm Xe/MMTB**, **Loại Xe/MMTB** và mã. Nếu nhóm chưa có loại hoạt động, cần bổ sung danh mục trước.',
      'Chọn khu liên hợp và nhập mã, biển số. Trong thẻ kỹ thuật, điền số khung, số máy, kích thước và thông số nếu có. Với xe, nhập giờ máy và số km ban đầu ở thẻ **Nhiên liệu & Trạng thái**.',
      ...(rental ? ['Ở **Hợp đồng thuê ngoài**, nhập số hợp đồng, chọn hoặc nhập đơn vị cho thuê, ngày bắt đầu và ngày kết thúc. Bên cho thuê mới được thêm khi lưu.'] : []),
      'Kiểm tra các trường đánh dấu bắt buộc và bấm nút thêm cuối biểu mẫu. Với phương tiện, bấm **Thêm mới phương tiện**.'
    ], 'Tìm lại theo mã vừa tạo. Hồ sơ mới chưa phân bổ cho đơn vị sử dụng.', create),
    task('Nhập nhiều hồ sơ từ Excel', [
      'Tải **File mẫu Xe/MMTB** ở đúng danh sách mua hoặc thuê. Giữ tiêu đề mẫu, điền mã, tên, nhóm và loại đúng danh mục.',
      'Kiểm tra mã trùng. Chọn **Nhập Xe/MMTB từ Excel** rồi chọn tệp trên máy, tối đa 10 MB. Chỉ dùng liên kết HTTPS cho ảnh và chứng từ.',
      'Theo dõi kết quả từng dòng. Ghi lại số đã tạo và các lỗi trước khi đóng. Sửa riêng các dòng chưa lưu rồi nhập lại.'
    ], 'Kiểm tra lại số hồ sơ mới bằng mã xe. Không nạp lại những dòng đã tạo thành công.', () => create() && allowed(key,'import')),
    task('Sửa hồ sơ và kiểm tra định mức', [
      'Tìm đúng mã, chọn bút sửa tại **Tác vụ**. Đối chiếu định danh và chủng loại trước khi đổi thông số.',
      'Nếu được sửa định mức, chỉ dùng một loại lít/giờ hoặc lít/km. Muốn đổi cơ sở tính, xóa giá trị cũ trước khi nhập loại mới.',
      'Nếu biểu mẫu yêu cầu, nhập lý do và liên kết HTTPS của biên bản. Bấm **Lưu thay đổi** rồi mở lại hồ sơ.'
    ], 'Đối chiếu định mức và đơn vị tính đã lưu. Việc đổi đơn vị sử dụng được thực hiện qua giao nhận.', key+'.edit'),
    task('Đổi trạng thái tài sản', ['Bấm **Đổi trạng thái** trên dòng cần cập nhật.', 'Đọc trạng thái hiện tại, chọn trạng thái mới trong danh sách được phép và điền lý do.', 'Bấm **Lưu trạng thái**. Nếu dòng biến mất do bộ lọc cũ, bỏ lọc và tìm theo mã.'], 'Đối chiếu nhãn trạng thái của đúng xe sau khi lưu.', key+'.status'),
    task('Thay đồng hồ hoặc hiệu chỉnh số nhập sai', [
      'Mở hồ sơ phương tiện → **Đồng hồ và minh chứng**. Đọc số hiện tại và lịch sử thay đổi.',
      'Chọn **Thay đồng hồ** nếu thay thiết bị, hoặc **Hiệu chỉnh chỉ số nhập sai** để sửa dữ liệu. Chọn đúng giờ máy hoặc km.',
      'Nhập chỉ số cũ, chỉ số mới không âm, thời điểm hiệu lực, nguyên nhân và liên kết HTTPS của biên bản.',
      'Bấm **Lưu đồng hồ và minh chứng**, kiểm tra lịch sử và lũy kế sau thay đổi.'
    ], 'Lịch sử nhật ký được giữ. Kiểm tra đồng hồ áp dụng khi lập nhật ký tiếp theo.', 'meterChanges.create'),
    ...(rental ? [
      task('Gia hạn hoặc tiếp tục thuê', ['Tìm xe cần gia hạn. Đối chiếu số hợp đồng và đơn vị cho thuê.', 'Chọn **Gia hạn** hoặc **Tiếp tục thuê** trên dòng. Kiểm tra kỳ thuê và nhập thời hạn mới. Khi gia hạn, ngày kết thúc phải sau ngày cũ và không trước hôm nay.', 'Bấm **Lưu kỳ thuê**. Tìm lại xe theo mã và kiểm tra ngày kết thúc.'], 'Kiểm tra kỳ thuê mới trong danh sách.', 'rental.edit'),
      task('Tạm dừng thuê', ['Xác định hợp đồng và kỳ đang hiệu lực.', 'Chọn **Tạm dừng thuê**. Đọc lại mã xe trong popup để tránh dừng nhầm kỳ.', 'Bấm **Lưu kỳ thuê** khi đã kiểm tra, hoặc **Hủy** nếu chưa đúng.'], 'Mở lại hồ sơ để kiểm tra trạng thái thuê.', 'rental.edit')
    ] : []),
    task('Loại biên hồ sơ', ['Mở chi tiết và đối chiếu mã, chủng loại, đơn vị với hồ sơ đã được phép loại biên.', 'Bấm **Loại biên**, đọc lại tên tài sản trong hộp xác nhận. Nhập lý do ít nhất 3 ký tự.', 'Xác nhận nếu đúng. Nếu chọn nhầm, hủy hộp thoại.'], 'Tìm xe ở **Đã loại biên** và kiểm tra lý do.', () => isCatalogAdmin(user()) || user()?.role === 'FARM_MANAGER' && allowed(key,'delete')),
    task('Xuất danh sách Xe/MMTB', ['Lọc đúng nhóm và trạng thái, kiểm tra số hồ sơ phù hợp.', 'Bấm **Xuất Excel**, đợi tệp được chuẩn bị và chọn tải xuống.', 'Mở tệp, đối chiếu mã và số lượng với danh sách đã lọc.'], 'Nếu xuất thiếu xe, kiểm tra cả bộ lọc từ liên kết và phạm vi đơn vị.', key+'.export')
  ];
}
const alloc = (action: string) => () => allowed('menuAllocationHistory') && allowed('allocation',action);
const transfer = () => allowed('allocation','create') && ['SUPER_ADMIN','FARM_MANAGER'].includes(user()?.role || '');
export const fleet: Topics = {
  '/doi-xe': profiles(false),
  '/doi-xe/xe-thue': profiles(true),
  '/doi-xe/phan-xe': [
    task('Kiểm tra đơn vị đang giữ xe', ['Bấm **Hiện** bên phải **Tình trạng phân bổ** để chọn thẻ lọc. Mở **Bộ lọc nâng cao** để chọn nhóm xe.', 'Tìm mã xe hoặc biển số. Chọn **Hiện tất cả** để xem đơn vị cũ, bãi và nhân sự quản lý.', 'Ở Tác vụ, bấm mắt xem chi tiết phân bổ và lịch sử.'], 'Đối chiếu ngày phân bổ và đơn vị hiện tại trước khi chọn nghiệp vụ.'),
    task('Phân bổ lần đầu bằng chứng từ đã ký', [
      'Lọc **Chưa phân bổ**, bấm biểu tượng hai mũi tên tại dòng xe để mở thẳng biểu mẫu. Nếu bắt đầu bằng **Lập phiếu**, chọn **Phân xe** trong cửa sổ **Chọn nghiệp vụ Xe/MMTB**, rồi thêm xe.',
      'Chọn xí nghiệp nhận, kiểm tra lại danh sách xe chưa phân bổ. Chọn bãi tập kết thuộc xí nghiệp nhận.',
      'Điền ngày hiệu lực và **Mục đích và lý do bàn giao**. Hệ thống lấy công việc được phép theo loại của từng xe.',
      'Nhập **Số chứng từ đã ký**, gắn liên kết chứng từ và kiểm tra lại tất cả mã xe. Bấm **Lưu và áp dụng** khi chứng từ khớp.'
    ], 'Đối chiếu đơn vị và bãi mới ở danh sách đã phân bổ.', transfer),
    task('Điều chuyển một xe hoặc cả lô', [
      'Chọn **Đã phân bổ**. Với nhiều xe, bật **Chọn nhiều xe** và đánh dấu tối đa 100 tài sản cùng đơn vị giao và khu liên hợp. Không trộn xe chưa phân bổ.',
      'Bấm nút chọn nghiệp vụ rồi **Điều chuyển**. Kiểm tra nguồn, danh sách xe, xí nghiệp nhận và bãi tập kết.',
      'Nhập ngày hiệu lực và **Mục đích và lý do bàn giao**. Điền số chứng từ, đính kèm bản đã ký.',
      'Kiểm tra đơn vị đi và đến trước khi bấm **Lưu và áp dụng**.'
    ], 'Tìm mã xe và so sánh đơn vị cũ, đơn vị chủ quản và ngày phân bổ mới.', transfer),
    task('Thu hồi ngay về bãi', [
      'Ở **Đã phân bổ**, tìm xe và bấm biểu tượng hai mũi tên trong **Tác vụ**. Hoặc bấm **Lập phiếu** để chọn xe trong cửa sổ thu hồi.',
      'Trong **Chọn nghiệp vụ Xe/MMTB**, bấm **Thu hồi**. Không cần lập đề xuất, chứng từ ký hoặc phiếu giải trình D+3.',
      'Tại **Thu hồi xe/MMTB**, kiểm tra **Xí nghiệp giao** và từng mã xe. Nếu lập từ nút chung, chọn đơn vị trước rồi thêm một hoặc nhiều xe cùng đơn vị. Bấm dấu × trên dòng để bỏ xe chọn nhầm.',
      'Chọn **Bãi tiếp nhận thu hồi** trong cùng khu liên hợp. Có thể để trống ghi chú. Kiểm tra lịch chưa thực hiện sẽ bị rút từ hôm nay.',
      'Bấm **Thu hồi ngay**. Khi có thông báo thành công, đối chiếu số lượng, mã GN và tên bãi. Nếu báo xung đột, kiểm tra đúng xe và nội dung được báo trước khi thử lại.'
    ], 'Xe về **Chưa phân bổ** tại bãi đã chọn ngay khi lưu thành công. Phiếu giải trình D+3 nếu có vẫn giữ nguyên.', () => isFleetAdmin(user()) || transfer() && ['A02','A03'].includes(group() || ''), 'recall'),
    task('Lập phiếu mượn ngay từ dòng xe', [
      'Chọn xe đã phân bổ. Bấm biểu tượng hai mũi tên trong **Tác vụ** rồi chọn **Mượn xe**.',
      'Kiểm tra đơn vị cho mượn và xe được điền sẵn. Chọn bên mượn khác đơn vị cho mượn trong cùng khu liên hợp.',
      'Nhập thời gian mượn, **Mục đích và lý do mượn xe** và bổ sung tài liệu khi biểu mẫu yêu cầu. Đối chiếu lại danh sách xe trước khi gửi đề nghị.'
    ], 'Ghi lại mã phiếu để theo dõi việc xác nhận và giao nhận xe.', () => allowed('borrowing','create') && ['SUPER_ADMIN','FARM_MANAGER'].includes(user()?.role || '')),
    task('Cấp biên bản mặc định cho hồ sơ thiếu căn cứ', ['Mở **Cấp biên bản mặc định**, lọc xí nghiệp và chọn **Có thể cấp mặc định**.', 'Đối chiếu đơn vị hiện tại với nhật ký và tình trạng xe. Tách riêng dòng **Cần đối chiếu**.', 'Chọn tối đa 100 hồ sơ phù hợp, kiểm tra số lượng rồi bấm **Cấp cho…**.'], 'Đây là căn cứ tạm theo đơn vị hiện tại. Kiểm tra hồ sơ đã có căn cứ sau khi cấp.', () => isCatalogAdmin(user()))
  ],
  '/doi-xe/lich-su': [
    task('Truy phiếu, tra lịch sử và xuất CSV', ['Chọn loại biến động được hiển thị. Nhập mã phiếu, xe hoặc biển số. Lọc xí nghiệp, trạng thái và khoảng **Ngày lập**.', 'Bấm **Xem chi tiết**. Đối chiếu đơn vị giao, bên nhận, ngày thực tế, chứng từ và lịch sử cập nhật.', 'Đóng chi tiết rồi bấm **Xuất CSV** để lấy danh sách đang lọc. Nếu vào từ hồ sơ xe, dùng **Bỏ lọc** để xem lại phạm vi chung.'], 'Dùng mã phiếu để phân biệt các lần giao nhận cùng một xe.'),
    task('Xem xét hoặc trả hồ sơ phân bổ', ['Mở phiếu **Chờ xem xét** và kiểm tra tài sản, đơn vị, mục đích và căn cứ.', 'Chọn **Xem xét đề xuất** nếu đủ hồ sơ. Chọn **Trả lại hồ sơ** nếu thiếu và mô tả nội dung cần sửa.', 'Nhập **Nội dung / lý do** rồi bấm **Xác nhận thao tác**.'], 'Kiểm tra dòng sự kiện mới và trạng thái phiếu.', alloc('edit')),
    task('Ghi quyết định hoặc căn cứ thu hồi', ['Mở phiếu cần quyết định. Chọn **Ghi quyết định TGĐ** hoặc **Ghi căn cứ thu hồi**.', 'Chọn kết quả. Nếu điều chỉnh xí nghiệp nhận, chọn lại đơn vị và nhập mục đích bàn giao tại xí nghiệp mới.', 'Điền người quyết định, ngày, số văn bản hoặc căn cứ chỉ đạo và nội dung. Kiểm tra lại rồi bấm **Xác nhận thao tác**.'], 'Xem lịch sử để xác định hồ sơ được chuyển tiếp hay bị trả.', () => alloc(group() === 'A03' ? 'edit' : 'approve')()),
    task('Lập biên bản bàn giao hoặc thu hồi', ['Mở phiếu đã có quyết định và chọn lập biên bản tương ứng.', 'Nhập số biên bản, ngày thực tế, người giao và nhận, tình trạng, loại và chỉ số đồng hồ, nhiên liệu, phụ kiện.', 'Bổ sung chứng từ, ghi nội dung và bấm **Xác nhận thao tác**.'], 'Kiểm tra phiếu chờ bên giao xác nhận.', alloc('approve')),
    task('Xác nhận giao, nhận hoặc báo sai khác', ['Mở phiếu đang chờ đơn vị mình. Đối chiếu hiện trạng thực tế, đồng hồ, nhiên liệu và phụ kiện với biên bản.', 'Bên giao chọn **Xác nhận giao**. Bên nhận kiểm tra rồi chọn **Xác nhận nhận** nếu khớp. Nếu lệch, chọn **Báo sai khác** và mô tả từng điểm.', 'Nhập nội dung xác nhận hiện trạng, kiểm tra chứng từ rồi bấm **Xác nhận thao tác**.'], 'Kiểm tra **Đã tiếp nhận** hoặc **Sai khác chờ xử lý**.', alloc('confirm')),
    task('Xử lý sai khác và giao lại', ['Lọc **Sai khác chờ xử lý** rồi mở chi tiết.', 'So báo cáo sai khác với biên bản và chứng từ. Chọn **Xử lý sai khác và giao lại**.', 'Ghi nội dung xử lý và bấm **Xác nhận thao tác**. Theo dõi lượt giao nhận tiếp theo.'], 'Kiểm tra lịch sử trước khi yêu cầu hai bên xác nhận lại.', alloc('approve')),
    task('Hoàn tất bằng chứng từ đã ký', ['Mở phiếu có thao tác **Ghi nhận chứng từ đã ký**.', 'Nhập ngày hiệu lực, số chứng từ và gắn bản đã ký.', 'Đối chiếu xe và hai bên rồi bấm **Lưu và áp dụng**.'], 'Mở lại phiếu để kiểm tra căn cứ và ngày hiệu lực.', alloc('create'))
  ],
  '/doi-xe/nhu-cau-bo-sung': [
    task('Theo dõi số lượng đã đáp ứng', ['Tìm số đơn YC, xí nghiệp, loại xe hoặc công việc.', 'Chọn thẻ giai đoạn hoặc chuyển Danh sách/Kanban. Bấm **Theo dõi** hoặc chọn dòng yêu cầu.', 'So số lượng yêu cầu, thời điểm cần xe, phương án và số xe thực nhận.'], 'Đơn hoàn thành khi đã nhận đủ xe theo phương án.'),
    task('Gửi yêu cầu bổ sung xe', ['Bấm **Yêu cầu bổ sung xe** và chọn **XN yêu cầu**.', 'Chọn **Loại xe**, nhập số lượng, **Cần từ ngày** và ngày kết thúc nếu có.', 'Điền **Công việc và lý do yêu cầu xe** rồi gắn minh chứng nếu có. Kiểm tra trước khi bấm **Lưu và gửi đề xuất**.'], 'Tìm lại số YC tại **Lập đơn**.', 'vehicleRequests.create'),
    task('Tiếp nhận đơn và bắt đầu xem xét', ['Chọn giai đoạn **Lập đơn** và bấm **Xử lý**.', 'Chọn **Đánh dấu đã xem**, kiểm tra nội dung rồi bấm **Xác nhận thao tác**.', 'Khi bắt đầu xử lý, chọn **Bắt đầu xem xét** rồi xác nhận.'], 'Đơn chuyển sang giai đoạn đang xem xét.', 'vehicleRequests.confirm'),
    task('Đề xuất phương án hoặc mở lại nhu cầu', ['Mở YC và kiểm tra nguồn xe, số lượng, thời gian cần.', 'Chọn **Đề xuất phương án**. Nếu từng chốt chưa đáp ứng, chọn **Mở lại nhu cầu**.', 'Chọn phương án phân bổ, điều chuyển, mượn hoặc chưa đáp ứng. Ghi căn cứ và bấm **Xác nhận thao tác**.'], 'Kiểm tra phương án vừa ghi trong lịch sử YC.', 'vehicleRequests.edit'),
    task('Chốt phương án đáp ứng', ['Mở yêu cầu và so đề xuất với nguồn xe khả dụng.', 'Bấm **Chốt phương án**, chọn kết quả, nhập nội dung quyết định và xác nhận.', 'Kiểm tra liên kết hồ sơ thực hiện phương án. Theo dõi số lượng thực nhận.'], 'Chốt phương án chưa đồng nghĩa xí nghiệp đã nhận xe.', 'vehicleRequests.approve')
  ]
};
