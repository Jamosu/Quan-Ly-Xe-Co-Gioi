import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { DashboardWorkBatches } from './DashboardWorkBatches';
/**
 * BrdOperationalSummary — UC23/UC25 Dashboard tổng KLH theo BRD v2.7
 *
 * Hiển thị:
 *  - Số xe hoạt động / tổng xe (toàn KLH và từng XN)
 *  - Phân bố trạng thái ngày và số xe chưa có nhật ký xác nhận
 *  - Năng suất thực tế so với định mức
 *  - Nhiên liệu thực tế so với định mức
 *  - Số ngoại lệ đang mở theo loại
 *  - Tỷ lệ nhập liệu đúng hạn theo XN
 *
 * Nguồn dữ liệu: fleetOperationsApi.report() — dữ liệu đã xác nhận, không mock.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart2,
  Building2,
  CheckCircle,
  ClipboardList,
  Droplets,
  Timer,
} from 'lucide-react';
import { fleetOperationsApi, OperationalReport } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { reportToday } from '../../utils/dailyReportForm';
import { DataTable } from '../../components/data-display/DataTable';
import { DashboardDonut } from './DashboardDonut';
import { workplaceSections } from '../../../../backend/src/permissions/permission-catalog';

const fmt = (v: number | null | undefined, dec = 0) =>
  v == null ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: dec });

const fuelVariance = (actual: number, standard: number) => {
  if (!standard) return null;
  return ((actual - standard) / standard) * 100;
};

const pct = (n: number | null | undefined) =>
  n == null ? '—' : `${n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;

const activityStateLabels: Record<string, string> = {
  WORKING: 'Hoạt động',
  READY_IDLE: 'Sẵn sàng, không hoạt động',
  BROKEN_WAITING: 'Hỏng, chờ xử lý',
  IN_WORKSHOP: 'Đang sửa chữa / bảo dưỡng',
};

const activityStateColors: Record<string, string> = {
  WORKING: '#059669',
  READY_IDLE: '#0284c7',
  BROKEN_WAITING: '#e11d48',
  IN_WORKSHOP: '#d97706',
};

export function BrdOperationalSummary({ date, managementUnitId }: { date?: string; managementUnitId?: number }) {
  const complexCode = useAppStore(s => s.selectedKLH);
  const regionCode = useAppStore(s => s.selectedRegion);
  const selectedUnit = useAppStore(s => s.selectedManagementUnit);
  const userId = useAppStore(s => s.currentUser?.id);
  const access = usePermissions(s => s.access);

  const [data, setData] = useState<OperationalReport | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const phone = usePhoneLayout();
  const [progressOpen, setProgressOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const today = date || reportToday();
  const sections = workplaceSections(canUseScreen, access?.groupCode);
  const hasProgress = sections.activity || sections.batches || sections.compliance || sections.fuel || sections.productivity;
  const allowedOps = canUseScreen('workplace') && (hasProgress || sections.exceptions || sections.explanations);

  useEffect(() => {
    const refresh = () => setRevision(v => v + 1);
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, []);

  useEffect(() => {
    if (!allowedOps) return;
    setData(null);
    setError('');
    setExpanded(null);
    const controller = new AbortController();
    fleetOperationsApi
      .report({ reportContext: 'WORKPLACE', date: today, complexCode, regionCode, managementUnitId }, controller.signal)
      .then(row => {
        if (!controller.signal.aborted) { setError(''); setData(row); }
      })
      .catch(e => {
        if (!controller.signal.aborted) { setData(null); setError(apiErrorMessage(e)); }
      });
    return () => controller.abort();
  }, [today, complexCode, regionCode, selectedUnit, userId, managementUnitId, access, revision, allowedOps]);

  if (!allowedOps) return canUseScreen('workplace') && !canUseScreen('workAssignments')
    ? <p className="fleet-home-empty">Nhóm quyền chưa được cấp nội dung nghiệp vụ trên Workplace.</p>
    : null;

  // --- Derived metrics ---
  const totalHours = data?.hours ?? 0;
  const totalStandardFuel = data?.standardFuel ?? 0;
  const totalActualFuel = data?.receivedFuel ?? 0;
  const fuelVar = fuelVariance(totalActualFuel, totalStandardFuel);
  const fuelOverTolerance = fuelVar != null && fuelVar > 10;

  const reportedStates = Object.keys(activityStateLabels).map(key => ({ key, count: data?.states[key] ?? 0 }));
  const totalReported = reportedStates.reduce((total, state) => total + state.count, 0);
  const unreported = data?.states.UNREPORTED ?? 0;

  // Exceptions open
  const openExceptions = data?.exceptions.filter(
    e => e.status !== 'RESOLVED' && ['VIOLATION', 'REVIEW'].includes(e.evidence?.state || ''),
  ) ?? [];

  const selectedExceptions = expanded === 'violations' || expanded === 'reviews' ? openExceptions.filter(row => row.evidence?.state === (expanded === 'violations' ? 'VIOLATION' : 'REVIEW')) : [];
  const violationCount = openExceptions.filter(row => row.evidence?.state === 'VIOLATION').length;

  const unitSummary = data?.unitSummary ?? [];

  const explanations = [
    ...openExceptions.map(row => ({ title: row.title, explanation: row.explanation })),
    ...(data?.inspections ?? []).map(row => ({ title: [row.assetCode, row.conclusion].filter(Boolean).join(' · '), explanation: row.explanation })),
  ];
  const openExplanations = [...new Map(explanations.flatMap(({ title, explanation }) =>
    explanation && explanation.status !== 'CLOSED' ? [[explanation.id, { id: explanation.id, title }] as const] : [],
  )).values()];
  const diaryView = expanded === 'diary-confirmed' || expanded === 'diary-missing' ? expanded : null;
  const unitNames = diaryView ? new Map(unitSummary.map(unit => [unit.id, unit.name])) : null;
  const diaryRows = diaryView ? (data?.daily ?? [])
    .filter(row => (row.activity === 'UNREPORTED') === (diaryView === 'diary-missing'))
    .map(row => ({ id: row.assetKey, code: row.code, name: row.name, unit: unitNames?.get(row.managementUnitId) || '—', activityLabel: row.activity === 'UNREPORTED' ? 'Chưa xác nhận' : activityStateLabels[row.activity] || row.activity })) : [];
  const pendingDiaryPath = `/nhap-bao-cao-ngay?month=${today.slice(0, 7)}&day=${today}&status=SUBMITTED_ON_TIME${managementUnitId ? `&unit=${managementUnitId}` : ''}`;

  // Productivity — only when attainment available
  const productive = data?.productivity.filter(p => p.attainment != null) ?? [];
  const avgAttainment =
    productive.length > 0
      ? productive.reduce((s, p) => s + (p.attainment ?? 0), 0) / productive.length
      : null;

  // Batches in progress
  const activeBatches = data?.batches.filter(b => !b.closedAt) ?? [];

  const toggle = (key: string) => setExpanded(p => (p === key ? null : key));

  return (
    <>
    {error && <p role="alert" className="brd-ops-error">{error}</p>}
    {!data && !error && <p role="status" className="text-sm text-slate-500">Đang tải tổng hợp hôm nay…</p>}
    {(sections.journal || sections.exceptions || sections.explanations) && <div className="workplace-sections">
      {sections.journal && <section className="workplace-panel" aria-labelledby="workplace-journal">
        <header className="workplace-section-heading">
          <div><ClipboardList size={18} aria-hidden="true" /><h2 id="workplace-journal">Nhật ký</h2></div>
        </header>
        <div className="workplace-chart">
          <DashboardDonut title="Tiến độ xác nhận" totalLabel="Xe cần nhật ký" loading={!data && !error} error={!!error} segments={[
            { id: 'confirmed', label: 'Đã xác nhận', value: totalReported, color: '#16835a', onSelect: () => toggle('diary-confirmed'), selected: expanded === 'diary-confirmed' },
            { id: 'unreported', label: 'Chưa có nhật ký xác nhận', value: unreported, color: '#d9992d', onSelect: () => toggle('diary-missing'), selected: expanded === 'diary-missing' },
          ]} />
        </div>
        <div className="workplace-panel-footer">
          {canUsePath('/nhap-bao-cao-ngay') && data ? (
            <Link to={pendingDiaryPath} className="brd-ops-link">Dòng chờ duyệt <b>{fmt(data.pendingCount)}</b> <ArrowUpRight size={13} aria-hidden="true" /></Link>
          ) : <span>Dòng chờ duyệt <b>{fmt(data?.pendingCount)}</b></span>}
        </div>

        <p className="workplace-section-note">Xe hỏng, bảo dưỡng hoặc ở xưởng ghi tình trạng ngày.</p>
        {data && diaryView && (
          <div className="min-w-0">
            <DataTable
              title={diaryView === 'diary-missing' ? 'Xe chưa có nhật ký xác nhận' : 'Xe đã có nhật ký xác nhận'}
              data={diaryRows}
              columns={[
                { key: 'code', title: 'Mã xe' },
                { key: 'name', title: 'Tên xe' },
                { key: 'unit', title: 'Xí nghiệp' },
                { key: 'activityLabel', title: 'Tình trạng hôm nay' },
              ]}
              searchKeys={['code', 'name', 'unit']}
              useGlobalFilters={false}
              showExport={false}
            />
          </div>
        )}
      </section>}

      {(sections.exceptions || sections.explanations) && <section className="workplace-panel" aria-labelledby="workplace-exceptions">
        <header className="workplace-section-heading">
          <div><AlertTriangle size={18} aria-hidden="true" /><h2 id="workplace-exceptions">{sections.exceptions ? 'Ngoại lệ cần xử lý' : 'Giải trình ngoại lệ'}</h2></div>
        </header>
        {sections.exceptions && <div className="workplace-chart">
          <DashboardDonut title="Cơ cấu ngoại lệ" totalLabel="Ngoại lệ mở" loading={!data && !error} error={!!error} segments={[
            { id: 'violation', label: 'Vi phạm', value: violationCount, color: '#cc4255', onSelect: () => toggle('violations'), selected: expanded === 'violations' },
            { id: 'review', label: 'Cần đối chiếu', value: openExceptions.length - violationCount, color: '#d9992d', onSelect: () => toggle('reviews'), selected: expanded === 'reviews' },
          ]} />
        </div>}
        {sections.explanations && <div className="workplace-panel-footer">
          <button type="button" className="brd-ops-link" disabled={!data} aria-expanded={expanded === 'explanations'} onClick={() => toggle('explanations')}>
            Giải trình chưa đóng <b>{fmt(data ? openExplanations.length : null)}</b>
          </button>
        </div>}

        {data && (expanded === 'violations' || expanded === 'reviews' || expanded === 'explanations') && (
          <div className="min-w-0">
            {expanded !== 'explanations' ? (
              <>
                {selectedExceptions.length > 0 && <ul className="workplace-issue-list">
                  {selectedExceptions.slice(0, 20).map(row => <li key={row.id}>{row.title}</li>)}
                </ul>}
                {!selectedExceptions.length && <p className="workplace-section-note">Chưa có ngoại lệ đang mở trong phạm vi này.</p>}
                {selectedExceptions.length > 20 && <p className="workplace-section-note">Còn {fmt(selectedExceptions.length - 20)} ngoại lệ khác.</p>}
                {canUsePath('/ngoai-le-van-hanh') && <Link className="brd-ops-link" to="/ngoai-le-van-hanh">Mở danh sách ngoại lệ <ArrowUpRight size={13} aria-hidden="true" /></Link>}
              </>
            ) : (
              <>
                {!!openExplanations.length && <ul className="workplace-issue-list">
                  {openExplanations.slice(0, 20).map(row => <li key={row.id}><Link className="brd-ops-link" to={`/giai-trinh-ngoai-le?id=${row.id}`}>{row.title}</Link></li>)}
                </ul>}
                {!openExplanations.length && <p className="workplace-section-note">Chưa có giải trình cần xử lý trong phạm vi này.</p>}
                <Link className="brd-ops-link" to="/giai-trinh-ngoai-le">Mở danh sách giải trình <ArrowUpRight size={13} aria-hidden="true" /></Link>
              </>
            )}
          </div>
        )}
      </section>}
    </div>}

    {data && hasProgress && <details open={!phone || progressOpen} onToggle={event => { if (phone && event.target === event.currentTarget) setProgressOpen(event.currentTarget.open); }} className="workplace-progress">
      <summary>
        <span><Activity size={18} aria-hidden="true" /> Tiến độ công việc</span>
        {sections.batches && <span className="workplace-progress-count">{fmt(activeBatches.length)} đợt chưa đóng</span>}
      </summary>
      <section className="brd-ops" aria-label="Vận hành hôm nay">
        <header className="workplace-section-heading">
          <div><h2>Vận hành hôm nay</h2></div>
          {canUseScreen('operationalReports') && canUsePath('/bao-cao/hieu-qua-van-hanh') && (
            <Link to={`/bao-cao/hieu-qua-van-hanh?date=${today}${managementUnitId ? `&unit=${managementUnitId}` : ''}`} className="brd-ops-link">
              Báo cáo chi tiết <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
          )}
        </header>

      {sections.activity && <>
      <div className="brd-ops-row-label">
        <BarChart2 size={14} className="text-slate-500" />
        <span>Trạng thái trong ngày</span>
        {data && (
          <span className="text-xs text-slate-500 ml-auto">
            {fmt(data.officialCount)} dòng công việc đã duyệt{sections.journal && ` · ${fmt(data.pendingCount)} chờ duyệt`}
          </span>
        )}
      </div>
      {totalReported === 0 && (
        <p className="workplace-section-note">
          Chưa có tình trạng vận hành được xác nhận cho ngày {today.split('-').reverse().join('/')} trong phạm vi đang xem.
        </p>
      )}
      <div className="brd-ops-state-grid">
        {reportedStates.map(item => (
          <div
            key={item.key}
            className="brd-ops-state-card"
            style={{ borderColor: activityStateColors[item.key] }}
          >
            <span
              className="brd-ops-state-dot"
              style={{ background: activityStateColors[item.key] }}
            />
            <span className="brd-ops-state-label">{activityStateLabels[item.key]}</span>
            <b className="brd-ops-state-count" style={{ color: activityStateColors[item.key] }}>
              {totalReported > 0 ? fmt(item.count) : '—'}
            </b>
            {totalReported > 0 && (
              <span className="brd-ops-state-pct">{pct(item.count / totalReported * 100)}</span>
            )}
          </div>
        ))}
        <div className="brd-ops-state-card" style={{ borderColor: '#f59e0b' }}>
          <span className="brd-ops-state-dot" style={{ background: '#f59e0b' }} />
          <span className="brd-ops-state-label">Xe chưa có nhật ký xác nhận</span>
          <b className="brd-ops-state-count" style={{ color: '#a16207' }}>{fmt(unreported)}</b>
        </div>
      </div>

      {/* Stacked bar chart tỷ lệ trực quan */}
      {data && totalReported > 0 && (
        <div className="brd-ops-bar-track" title="Phân bố trạng thái ngày">
          {reportedStates.map(item =>
            item.count > 0 ? (
              <div
                key={item.key}
                title={`${activityStateLabels[item.key]}: ${item.count}`}
                style={{
                  width: `${(item.count / totalReported) * 100}%`,
                  background: activityStateColors[item.key],
                }}
              />
            ) : null,
          )}
        </div>
      )}
      </>}

      {(sections.activity || sections.fuel || sections.productivity) && <div className="brd-ops-kpi-grid">
        {/* Giờ làm việc */}
        {sections.activity && <div className="brd-ops-kpi">
          <div className="brd-ops-kpi-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
            <Timer size={16} />
          </div>
          <div>
            <span>Giờ máy đã xác nhận</span>
            <b>{data.officialCount > 0 ? fmt(totalHours, 1) : '—'}</b>
          </div>
        </div>}

        {/* Nhiên liệu thực tế / định mức (BRD: so sánh với định mức) */}
        {sections.fuel && <div className={`brd-ops-kpi ${fuelOverTolerance ? 'brd-ops-kpi--warn' : ''}`}>
          <div
            className="brd-ops-kpi-icon"
            style={{ background: fuelOverTolerance ? '#fff7ed' : '#eff6ff', color: fuelOverTolerance ? '#ea580c' : '#2563eb' }}
          >
            <Droplets size={16} />
          </div>
          <div>
            <span>Nhiên liệu cấp / định mức (lít)</span>
            <b>
              {data.officialCount > 0 || totalActualFuel !== 0 ? `${fmt(totalActualFuel, 0)} / ${fmt(totalStandardFuel, 0)}` : '—'}
            </b>
            {fuelVar != null && (
              <small style={{ color: fuelOverTolerance ? '#ea580c' : '#059669', fontWeight: 600 }}>
                {fuelVar > 0 ? '+' : ''}{pct(fuelVar)} so định mức
              </small>
            )}
          </div>
        </div>}

        {/* Năng suất (BRD: so với định mức) */}
        {sections.productivity && <div className="brd-ops-kpi">
          <div className="brd-ops-kpi-icon" style={{ background: '#fdf4ff', color: '#7c3aed' }}>
            <Activity size={16} />
          </div>
          <div>
            <span>Đạt năng suất định mức</span>
            <b>{avgAttainment != null ? pct(avgAttainment) : '—'}</b>
            <small>
              {productive.length > 0
                ? `${productive.length} cặp loại xe × công việc có định mức`
                : 'Chưa đủ dữ liệu'}
            </small>
          </div>
        </div>}

      </div>}

      {/* Row 2b: Xe hoạt động / tổng xe theo Xí nghiệp (BRD UC23: số xe hoạt động/tổng xe toàn KLH và từng XN) */}
      {sections.activity && unitSummary.some(u => u.total > 0) && (
        <details open className="brd-ops-section">
          <summary className="brd-ops-section-title">
            <Building2 size={15} className="text-emerald-600" />
            <span>
              Xe xác nhận hoạt động / Tổng xe theo xí nghiệp (
              {totalReported > 0 ? fmt(data.states.WORKING ?? 0) : '—'} / {fmt(unitSummary.reduce((sum, u) => sum + u.total, 0))} xe
              )
            </span>
          </summary>

          <div className="p-3">
            <div className="brd-ops-unit-grid">
              {unitSummary
                .filter(u => u.total > 0)
                .sort((a, b) => b.total - a.total)
                .map(u => {
                  const hasConfirmedStatus = u.total > (u.states.UNREPORTED ?? 0);
                  return (
                    <div key={u.id} className="brd-ops-unit-card">
                      <span title={u.name}>{u.name}</span>
                      <b>
                        {hasConfirmedStatus ? fmt(u.working) : '—'} <small className="text-xs text-slate-400 font-normal">/ {fmt(u.total)}</small>
                      </b>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="inline-block w-2 h-2 rounded-full" style={{ background: u.working > 0 ? '#059669' : '#94a3b8' }} />
                        <span>{hasConfirmedStatus ? `${pct(u.working / u.total * 100)} xác nhận hoạt động` : 'Chưa có xác nhận'}</span>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </details>
      )}

      {/* Tỷ lệ nhập liệu đúng hạn theo XN */}
      {sections.compliance && unitSummary.length > 0 && (
        <details open className="brd-ops-section">
          <summary className="brd-ops-section-title">
            <ClipboardList size={15} className="text-blue-600" />
            <span>Nhập liệu đúng hạn theo xí nghiệp</span>
          </summary>

          {/* Summary: tổng compliance */}
          {data?.compliance && (
            <div className="brd-ops-compliance-summary">
              <div>
                <span>Đúng hạn</span>
                <b style={{ color: '#059669' }}>{fmt(data.compliance.onTime)}</b>
              </div>
              <div>
                <span>Trễ</span>
                <b style={{ color: '#d97706' }}>{fmt(data.compliance.late)}</b>
              </div>
              <div>
                <span>Quá hạn chưa xong</span>
                <b style={{ color: '#e11d48' }}>{fmt(data.compliance.missing)}</b>
              </div>
              <div>
                <span>Tỷ lệ đúng hạn</span>
                <b
                  style={{
                    color:
                      (data.compliance.onTimeRate ?? 0) >= 95
                        ? '#059669'
                        : (data.compliance.onTimeRate ?? 0) >= 80
                        ? '#d97706'
                        : '#e11d48',
                  }}
                >
                  {pct(data.compliance.onTimeRate)}
                </b>
              </div>
            </div>
          )}

                      <div className="brd-ops-compliance-table">
              <div className="brd-ops-compliance-head">
                <span>Xí nghiệp</span>
                <span>Đúng hạn</span>
                <span>Trễ</span>
                <span>Quá hạn</span>
                <span>Tỷ lệ</span>
              </div>
              {unitSummary.map(u => (
                <div key={u.id} className="brd-ops-compliance-row">
                  <span className="font-medium text-slate-800 truncate">{u.name}</span>
                  <span className="text-emerald-700 font-semibold">{u.compliance.onTime}</span>
                  <span className="text-amber-700 font-semibold">{u.compliance.late}</span>
                  <span className="text-rose-700 font-semibold">{u.compliance.missing}</span>
                  <span
                    style={{
                      color:
                        (u.compliance.onTimeRate ?? 0) >= 95
                          ? '#059669'
                          : (u.compliance.onTimeRate ?? 0) >= 80
                          ? '#d97706'
                          : '#e11d48',
                      fontWeight: 700,
                    }}
                  >
                    {pct(u.compliance.onTimeRate)}
                  </span>
                </div>
              ))}
              {canUsePath('/bao-cao/tuan-thu-nhap-lieu') && (
                <Link
                  to="/bao-cao/tuan-thu-nhap-lieu"
                  className="brd-ops-link mt-2 inline-flex"
                >
                  Mở báo cáo tuân thủ <ArrowUpRight size={13} />
                </Link>
              )}
            </div>
        </details>
      )}

      {sections.batches && <DashboardWorkBatches batches={activeBatches} date={today} defaultExpanded />}
      </section>
    </details>}
    </>
  );
}
