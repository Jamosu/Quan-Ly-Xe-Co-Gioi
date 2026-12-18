import React from 'react';
import { useLocation, NavLink } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';
import { VEHICLE_CATALOG_TITLE } from '../config/fleetCatalogs';

const PATH_NAMES: Record<string, string> = {
  'dau-moi-nhap-lieu': 'Đầu mối nhập liệu',
  'ke-hoach-xi-nghiep': 'Kế hoạch đơn vị',
  'ngoai-le-van-hanh': 'Ngoại lệ vận hành',
  'kiem-tra-hien-truong': 'Kiểm tra hiện trường',
  'giai-trinh-ngoai-le': 'Giải trình ngoại lệ',
  'xe-ngay': 'Nhật ký hoạt động xe',
  'nhien-lieu-theo-xe': 'Bảng kê nhiên liệu xe',
  'them-trong-ngay': 'Thêm công việc trong ngày',
  'tiep-tuc': 'Tiếp tục công việc',
  'dieu-chinh-lich': 'Điều chỉnh lịch',
  'giao-cong-viec': 'Giao công việc',
  'ngoai-ke-hoach': 'Giao việc ngoài kế hoạch',
  'tu-ke-hoach': 'Giao theo kế hoạch',
  'phat-sinh': 'Công việc phát sinh',
  'nhat-ky': 'Nhật ký',
  'dot-cong-viec': 'Đợt & Lũy kế',
  'nhap-bao-cao-ngay': 'Nhập báo cáo ngày',
  'theo-cong-viec': 'Nhật ký theo công việc',
  'tinh-trang-xe': 'Tình trạng xe-ngày',
  'thay-dong-ho': 'Thay đồng hồ',
  'mo-lai-qua-han': 'Mở lại nhật ký quá hạn',
  'nhan-vien': 'Quản lý nhân viên',
  'cong-viec': 'Công việc',
  dashboard: 'Dashboard quản lý xe',
  workplace: 'Workplace',
  gps: 'Giám sát GPS trực tuyến',
  realtime: 'Bản đồ GPS',
  playback: 'Lịch sử hành trình',
  geofence: 'Vùng giám sát',
  'speed-alert': 'Cảnh báo tốc độ & Vùng',
  'offline-logs': 'Nhật ký mất kết nối',
  'doi-xe': 'Quản lý Xe & MMTB',
  'xe-thue': 'Quản lý Xe & MMTB thuê',
  'ho-so-xe': 'Danh sách Xe & MMTB',
  mmtb: 'Danh sách Xe & MMTB',
  'tiep-nhan': 'Mượn / Cho mượn Xe/MMTB',
  'giao-nhan': 'Hồ sơ giao nhận Xe/MMTB',
  'thiet-bi': 'Danh sách Xe & MMTB',
  'tai-san-khac': 'Danh sách Xe & MMTB',
  'may-thiet-bi': 'Máy & tài sản độc lập',
  'phan-xe': 'Phân xe',
  'lich-su-phan-xe': 'Lịch sử biến động xe',
  'bien-dong': 'Lịch sử biến động xe',
  'lich-su-xe': 'Lịch sử từng xe',
  'quyet-dinh-tgd': 'Quyết định TGĐ',
  'nhu-cau-bo-sung': 'Nhu cầu bổ sung xe',
  'gps-cam-bien': 'Thiết bị GPS & Cảm biến',
  'lich-su': 'Lịch sử',
  'lenh-dieu-xe': 'Lệnh điều xe & Vận hành',
  'ke-hoach': 'Kế hoạch',
  'tai-san-hu-hong': 'Xe & thiết bị hư hỏng',
  'nong-nghiep': 'Nông nghiệp',
  'cong-trinh': 'Công trình',
  'van-chuyen-noi-bo': 'Vận chuyển',
  'tao-moi': 'Lập kế hoạch mới',
  'chinh-sua': 'Chỉnh sửa kế hoạch',
  'lenh-nong-nghiep': 'Lệnh điều xe nông nghiệp',
  'lenh-cong-trinh': 'Lệnh điều xe công trình',
  'lenh-noi-bo': 'Lệnh điều xe Vận chuyển',
  'danh-sach': 'Lệnh điều xe',
  'chi-tiet': 'Chi tiết & Phân công',
  'van-chuyen': 'Vận chuyển',
  'phieu-can': 'Xác nhận khối lượng & Cân',
  'lai-xe': 'Quản lý lái xe & KPI',
  'ho-so': 'Hồ sơ lái xe & Thợ máy',
  'phan-cong': 'Phân công lái xe theo ca',
  'quan-ly-gplx': 'Quản lý GPLX & Hạn SK',
  'vi-pham': 'Lịch sử vi phạm',
  kpi: 'Bảng xếp hạng KPI thi đua',
  'xuong-btsc': 'Hư hỏng, bảo dưỡng & kiểm định',
  'sua-chua': 'Theo dõi sửa chữa',
  'bao-duong': 'Theo dõi bảo dưỡng',
  'yeu-cau': 'Công việc xưởng',
  'phieu-sua-chua': 'Công việc xưởng · Sửa chữa',
  'tien-do': 'Tiến độ sửa chữa (Kanban)',
  'dang-kiem': 'Đăng kiểm',
  'nhien-lieu': 'Quản lý nhiên liệu',
  'dinh-muc': 'Định mức tiêu hao khoán',
  'doi-chieu': 'Đối chiếu GPS vs Định mức',
  'ton-kho': 'Tồn kho bồn chứa xăng dầu',
  'canh-bao-sut-dau': 'Cảnh báo sụt dầu bất thường',
  'canh-bao': 'Cảnh báo & Thông báo',
  'chua-xu-ly': 'Trung tâm cảnh báo',
  'cau-hinh': 'Cấu hình ngưỡng an toàn',
  'thong-ke': 'Thống kê tần suất vi phạm',
  'bao-cao': 'Báo cáo',
  'danh-sach-lenh-dieu-xe': 'Báo cáo ngày tổng hợp',
  'nhom-quyen': 'Nhóm quyền & Nhân sự nhập liệu',
  'nang-suat': 'Báo cáo năng suất xe',
  'kpi-lai-xe': 'Báo cáo KPI lái xe',
  'chi-phi-btsc': 'Báo cáo chi phí BTSC',
  'so-sanh-klh': 'Báo cáo tổng hợp xe theo KLH',
  'danh-muc': 'Danh mục Xe/MMTB',
  'bieu-tuong-gps': 'Biểu tượng xe GPS',
  'ban-do-gps': 'Cấu hình bản đồ GPS',
  'co-cau-cong-ty': 'Cơ cấu công ty',
  'co-cau-to-chuc': 'Cơ cấu công ty',
  'quan-ly-du-an': 'Cơ cấu công ty',
  'cau-hinh-canh-bao': 'GPS & Quy tắc cảnh báo',
  'don-vi': 'Đơn vị / KLH / Đội xe',
  'chuc-danh': 'Chức danh',
  'danh-muc-ho-so': 'Danh mục hồ sơ tài xế',
  'nhom-xe': VEHICLE_CATALOG_TITLE,
  'loai-xe': VEHICLE_CATALOG_TITLE,
  'co-cau-don-vi': 'Cơ cấu tổ chức cơ giới',
  'trang-thai': 'Trạng thái Xe/MMTB',
  'loai-dang-kiem': 'Loại đăng kiểm/kiểm định',
  'dinh-muc-bao-duong': 'Định mức bảo dưỡng',
  'cau-hinh-gps': 'Cấu hình GPS',
  'nhan-su': 'Nhân sự quản lý & Nơi tập kết',
  'quan-ly-co-gioi': 'Nhân sự quản lý & Nơi tập kết',
  'quan-ly-khu-vuc': 'Quản lý xe & Khu vực phụ trách',
  'loai-cong-viec': 'Loại công việc & Lệnh',
  'lo-thua-tuyen-duong': 'Lô thửa & Tuyến đường',
  'vat-tu-phu-tung': 'Vật tư & Phụ tùng BTSC',
  'dinh-muc-ky-thuat': 'Định mức kỹ thuật',
  'phan-quyen': 'Phân quyền hệ thống',
  'nguoi-dung': 'Người dùng & Tài khoản',
  'vai-tro': 'Vai trò & Ma trận quyền',
  audit: 'Nhật ký hệ thống',
};

export const Breadcrumb: React.FC = () => {
  const location = useLocation();
  const pathSegments = location.pathname.split('/').filter(Boolean);
  const dailyWork = ['ke-hoach-xi-nghiep', 'giao-cong-viec', 'nhap-bao-cao-ngay', 'kiem-tra-hien-truong', 'ngoai-le-van-hanh', 'giai-trinh-ngoai-le'].includes(pathSegments[0]);

  return (
    <nav className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 mb-3 sm:mb-4">
      <NavLink to="/dashboard" className="flex items-center gap-1 hover:text-primary transition-colors">
        <Home className="w-3.5 h-3.5" />
        <span>Trang chủ</span>
      </NavLink>

      {dailyWork && <><ChevronRight className="w-3 h-3 text-slate-400 shrink-0" /><span>Công việc hằng ngày</span></>}
      {pathSegments.map((segment, index) => {
        const path = `/${pathSegments.slice(0, index + 1).join('/')}`;
        let targetPath = path;
        if (path === '/lenh-dieu-xe/chi-tiet' || (path === '/lenh-dieu-xe' && location.pathname.includes('/chi-tiet/'))) {
          const lastFrom = sessionStorage.getItem('dispatch_last_from_path');
          if (lastFrom) {
            targetPath = lastFrom;
          } else {
            const saved = sessionStorage.getItem('dispatch_page_/lenh-dieu-xe/danh-sach');
            targetPath = saved && Number(saved) > 1 ? `/lenh-dieu-xe/danh-sach?page=${saved}` : '/lenh-dieu-xe/danh-sach';
          }
        }
        const diaryDetail = pathSegments[0] === 'nhap-bao-cao-ngay' && pathSegments[1] === 'nhat-ky' && pathSegments.length === 3;
        if (diaryDetail && index === 1) return null;
        const isLast = index === pathSegments.length - 1;
        const isAllocation = ['phan-xe', 'lich-su-phan-xe', 'lich-su', 'quyet-dinh-tgd', 'tiep-nhan', 'giao-nhan'].includes(pathSegments[1]);
        const name = diaryDetail && isLast ? 'Chi tiết' : pathSegments[0] === 'ke-hoach-xi-nghiep' && index === 1 ? segment === 'tao-moi' ? 'Tạo kế hoạch' : 'Chi tiết kế hoạch' : path === '/nhap-bao-cao-ngay' && new URLSearchParams(location.search).get('view') === 'assignments' ? 'Nhập nhật ký theo công việc' : path === '/nhap-bao-cao-ngay/tao-moi' ? 'Lập báo cáo ngày' : pathSegments[0] === 'giao-cong-viec' && index === 1 && /^\d+$/.test(segment) ? 'Chi tiết công việc' : segment === 'doi-xe' && isAllocation ? 'Phân bổ & Mượn Xe/MMTB' : path === '/doi-xe/lich-su' ? 'Lịch sử biến động xe' : (segment === 'chinh-sua' && pathSegments[0] === 'giao-cong-viec' ? 'Điều chỉnh phân công' : PATH_NAMES[segment]) || segment;
        if (segment === 'doi-xe') targetPath = isAllocation ? pathSegments[1] === 'lich-su' ? '/doi-xe/lich-su' : '/doi-xe/phan-xe' : '/doi-xe';

        return (
          <React.Fragment key={path}>
            <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
            {isLast ? (
              <span className="font-semibold text-slate-800">{name}</span>
            ) : (
              <NavLink to={targetPath} className="hover:text-primary transition-colors">
                {name}
              </NavLink>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
};
