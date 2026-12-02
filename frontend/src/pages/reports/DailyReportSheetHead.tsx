import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';

export function DailyReportSheetHead({ actions = false, diary = false, audit = false, showUnit = false }: { actions?: boolean; diary?: boolean; audit?: boolean; showUnit?: boolean }) {
  const field = (index: number, rowSpan = 2) => <th key={index} scope="col" rowSpan={rowSpan}>{DAILY_REPORT_FIELDS[index].label}</th>;
  return <thead><tr><th scope="col" rowSpan={2}>STT</th>{showUnit && <th scope="col" rowSpan={2}>Đơn vị</th>}{Array.from({ length: 8 }, (_, index) => field(index))}<th scope="colgroup" colSpan={2}>Chỉ số đồng hồ giờ/km</th>{field(10)}<th scope="colgroup" colSpan={3}>Năng suất hoạt động</th><th scope="colgroup" colSpan={3}>Quản trị nhiên liệu</th>{field(17)}{diary && <><th scope="col" rowSpan={2}>Tình trạng hoạt động / Lý do</th><th scope="col" rowSpan={2}>Nguyên nhân nhập bù</th></>}{audit && <><th rowSpan={2}>Trạng thái</th><th rowSpan={2}>User</th></>}{actions && <th scope="col" rowSpan={2} className="daily-entry-actions">Tác vụ</th>}</tr><tr>{[8, 9, 11, 12, 13, 14, 15, 16].map(index => field(index, 1))}</tr></thead>;
}
