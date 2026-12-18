import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';

export function DailyReportSheetHead({ actions = false, diary = false, audit = false, showUnit = false, full = false }: { actions?: boolean; diary?: boolean; audit?: boolean; showUnit?: boolean; full?: boolean }) {
  if (full) {
    const heading = (key: string, rowSpan = 1) => {
      const field = DAILY_REPORT_FIELDS.find(field => field.key === key)!;
      const label = key === 'meterStart' ? 'Bắt đầu' : key === 'meterEnd' ? 'Kết thúc' : field.label;
      return <th key={key} rowSpan={rowSpan} data-field={key}><span className="table-cell-text" title={field.label}>{label}</span></th>;
    };
    const count = DAILY_REPORT_FIELDS.length + 1 + Number(showUnit) + (diary ? 2 : 0) + (audit ? 2 : 0) + Number(actions);
    const statusIndex = count - 1 - Number(actions);
    return <thead>
      <tr><th rowSpan={3}>STT</th>{DAILY_REPORT_FIELDS.slice(0, 8).map(field => heading(field.key, 3))}
        <th colSpan={2} rowSpan={2}>Chỉ số đồng hồ giờ/km</th>{heading('operatingTotal', 3)}
        <th colSpan={4}>Năng suất hoạt động</th><th colSpan={3}>Quản trị nhiên liệu</th>{heading('notes', 3)}
        {showUnit && <th rowSpan={3} className="daily-extra">Đơn vị</th>}
        {diary && <><th rowSpan={3} className="daily-extra">Tình trạng hoạt động / Lý do</th><th rowSpan={3} className="daily-extra">Nguyên nhân nhập bù</th></>}
        {audit && <><th rowSpan={3} className="daily-extra daily-user">User</th><th rowSpan={3} className="daily-extra daily-status">Trạng thái</th></>}
        {actions && <th rowSpan={3} className="daily-extra daily-entry-actions">Tác vụ</th>}
      </tr>
      <tr>{['outputUnit', 'actualOutput', 'actualHours', 'idleHours'].map(key => heading(key, 2))}
        <th colSpan={2}>Định mức nhiên liệu tiêu hao (l)</th>{heading('receivedFuel', 2)}</tr>
      <tr>{['meterStart', 'meterEnd', 'fuelRate', 'standardFuel'].map(key => heading(key))}</tr>
      <tr aria-hidden="true" className="daily-column-numbers">{Array.from({ length: count }, (_, index) => <th key={index} className={index === 0 ? 'daily-number-stt' : actions && index === count - 1 ? 'daily-entry-actions' : audit && index === statusIndex ? 'daily-status' : audit && index === statusIndex - 1 ? 'daily-user' : undefined}>{index + 1}</th>)}</tr>
    </thead>;
  }
  const groups = [
    { title: 'Chỉ số đồng hồ giờ/km', keys: ['meterStart', 'meterEnd'] },
    { title: 'Năng suất hoạt động', keys: ['outputUnit', 'actualOutput', 'actualHours', 'idleHours'] },
    { title: 'Quản trị nhiên liệu', keys: ['fuelRate', 'standardFuel', 'receivedFuel'] },
  ];
  return <thead><tr>{full ? <th rowSpan={2}>STT</th> : <>{audit && <th rowSpan={2}>ID công việc</th>}<th rowSpan={2}>{audit ? 'ID nhật ký' : 'STT'}</th></>}
    {showUnit && !full && <th rowSpan={2}>Đơn vị</th>}
    {DAILY_REPORT_FIELDS.map(field => {
      const group = groups.find(group => group.keys.includes(field.key));
      return group ? group.keys[0] === field.key && <th key={field.key} scope="colgroup" colSpan={group.keys.length}>{group.title}</th>
        : <th key={field.key} scope="col" rowSpan={2} data-field={field.key}>{full ? <span className="table-cell-text" title={field.label}>{field.label}</span> : field.label}</th>;
    })}
    {full && showUnit && <th rowSpan={2}>Đơn vị</th>}
    {diary && <><th rowSpan={2}>Tình trạng hoạt động / Lý do</th><th rowSpan={2}>Nguyên nhân nhập bù</th></>}
    {audit && (full ? <><th rowSpan={2}>User</th><th rowSpan={2} className="daily-status">Trạng thái</th></> : <><th rowSpan={2} className="daily-status">Trạng thái</th><th rowSpan={2}>User</th></>)}
    {actions && <th rowSpan={2} className="daily-entry-actions">Tác vụ</th>}
  </tr><tr>{DAILY_REPORT_FIELDS.filter(field => groups.some(group => group.keys.includes(field.key))).map(field => <th key={field.key} scope="col" data-field={field.key}>{full ? <span className="table-cell-text" title={field.label}>{field.label}</span> : field.label}</th>)}</tr></thead>;
}
