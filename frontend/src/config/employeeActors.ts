export const MECHANICAL_MANAGER_POSITION = 'Trưởng cơ giới XN';

// A07 là hệ thống, không phải chức danh của một nhân viên.
export const EMPLOYEE_ACTORS = [
  { code: 'A01', title: 'Ban lãnh đạo KLH' },
  { code: 'A02', title: 'Giám đốc Ban Cơ giới' },
  { code: 'A03', title: 'Chuyên viên Ban Cơ giới' },
  { code: 'A04', title: MECHANICAL_MANAGER_POSITION },
  { code: 'A05', title: 'Kế hoạch XN' },
  { code: 'A06', title: 'Quản trị hệ thống' },
];

export const POSITION_OPTIONS = [...EMPLOYEE_ACTORS.map(actor => actor.title), 'Tài xế', 'Đội trưởng'];
export const hasTeamLeaderTitle = (position?: string | null) => /^đội trưởng(?:\s|$)/u.test((position || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN'));
export const isEmployeeDriver = (position?: string | null) => /tài xế|lái xe|thợ lái/.test((position || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN'));
export const eligibleUnitPersonnel = (employee: { position?: string | null; isTeamLeader?: boolean }) => employee.position === MECHANICAL_MANAGER_POSITION;
