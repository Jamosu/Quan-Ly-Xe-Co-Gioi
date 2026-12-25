export type Entry = {
  id: number;
  type: 'REPAIR' | 'MAINTENANCE';
  status: string;
  incidentLocation?: string;
  issueDescription: string;
  resolution?: string;
  startedAt?: string;
  createdAt: string;
  appointmentAt?: string;
  lastProcessedAt?: string;
  plannedEndAt?: string;
  completedAt?: string;
  vehicle: {
    name: string;
    code: string;
    plate?: string;
    complexCode?: string;
    regionCode?: string;
    managementUnitId?: number;
  };
};

export const lanes = {
  intake: { label: 'Hẹn & tiếp nhận', color: 'bg-sky-50 text-sky-800', edge: 'border-t-sky-500' },
  work: { label: 'Đang xử lý', color: 'bg-indigo-50 text-indigo-800', edge: 'border-t-indigo-500' },
  wait: { label: 'Chờ vật tư / đối tác', color: 'bg-amber-50 text-amber-800', edge: 'border-t-amber-500' },
  review: { label: 'Đánh giá & bàn giao', color: 'bg-purple-50 text-purple-800', edge: 'border-t-purple-500' },
  done: { label: 'Đã bàn giao', color: 'bg-emerald-50 text-emerald-800', edge: 'border-t-emerald-500' },
  cancel: { label: 'Đã hủy', color: 'bg-slate-100 text-slate-600', edge: 'border-t-slate-400' },
};
export type Lane = keyof typeof lanes;
const steps: Record<string, [Lane, ...string[]]> = {
  PLANNED: ['intake', 'Đã hẹn'],
  RECEIVED: ['intake', 'Chờ tiếp nhận'],
  ASSESSED: ['work', 'Đang kiểm tra', 'Lập kế hoạch'],
  IN_PROGRESS: ['work', 'Đang thực hiện', 'Chờ đánh giá', 'Yêu cầu làm lại'],
  WAITING_PARTS: ['wait', 'Chờ vật tư'],
  WAITING_VENDOR: ['wait', 'Chờ đối tác'],
  READY_FOR_ACCEPTANCE: ['review', 'Chờ nghiệm thu', 'Chờ bàn giao'],
  COMPLETED: ['done', 'Đã bàn giao'],
  CANCELLED: ['cancel', 'Đã hủy'],
};
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .trim();
export const date = (s?: string) =>
  s && Number.isFinite(Date.parse(s))
    ? new Date(s).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' })
    : '—';

// QLSC mirrors a human-readable header. Old tickets include the issue on the same line.
// Match only the expected header positions. Never infer completion from free text.
export function readProgress(row: Entry) {
  const planned = row.status === 'PLANNED';
  const kind = row.type === 'REPAIR' ? 'Sửa chữa' : 'Bảo dưỡng';
  const raw = row.issueDescription || '';
  const [first, ...body] = raw.split('\n');
  const parts = first.split(' · ');
  const code = parts[planned ? 1 : 0] || '';
  const prefix = [code, kind, row.incidentLocation, ''].join(' · ');
  const valid = /^(SC|BD)-\d+$/.test(code);
  const header = !planned && valid && first.startsWith(prefix) ? first.slice(prefix.length).split(' · ') : [];
  const [group, ...labels] = steps[row.status] ?? ['work', 'Đang xử lý'];
  const description = header.shift();
  const stage = labels.includes(description) ? description : labels[0];
  const lane: Lane = stage === 'Chờ đánh giá' ? 'review' : group;
  const take = (label: string) => (header[0]?.startsWith(label) ? header.shift()!.slice(label.length) : '');
  const lead = take('Thợ chính ');
  const helpers: string[] = [];
  if (lead) while (header[0]?.startsWith('Thợ hỗ trợ ')) helpers.push(take('Thợ hỗ trợ '));
  const shift = lead ? take('Ca làm ') : '';
  take('Dự kiến ');
  take('Kết thúc ');
  const issue = description ? [header.join(' · '), ...body].filter(Boolean).join('\n') : raw;
  const closed = lane === 'done' || lane === 'cancel';
  const ticket = valid ? code : (planned ? 'Lịch hẹn' : 'Phiếu') + ' #' + Math.abs(row.id);
  const search = normalize(
    [
      row.vehicle.code,
      row.vehicle.plate,
      row.vehicle.name,
      row.incidentLocation,
      raw,
      row.resolution,
      kind,
      stage,
      ticket,
    ].join(' '),
  );
  return {
    ...row,
    ticket,
    kind,
    stage,
    lane,
    lead,
    helpers,
    shift,
    issue,
    search,
    closed,
    planned,
    unassigned: !closed && !planned && !lead,
    late: !closed && !planned && Date.parse(row.plannedEndAt || '') < Date.now(),
  };
}
export type Progress = ReturnType<typeof readProgress>;
