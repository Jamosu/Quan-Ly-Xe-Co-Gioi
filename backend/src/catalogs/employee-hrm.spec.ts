import { ForbiddenException } from '@nestjs/common';
import { Application, Role } from '@prisma/client';
import { buildHrmPlan } from './employee-hrm-plan';
import { assertEmployeeDirectoryAdmin } from './employee-hrm.service';
import { fetchHrmEmployees, HrmDirectory, HrmEmployee } from './employee-hrm-source';

const directory: HrmDirectory = {
  companies: [{ code: 'C01', name: 'Pháp nhân thử', active: true }],
  departments: [{ code: 'P01', name: 'Phòng ban thử', active: true, companyCode: null }],
  aliases: [{ sourceId: 'department-1', code: 'P01', active: true }],
  scope: { companies: [{ code: 'C01', sourceId: 'company-1', hrmCodes: ['C01.A'] }], activeOnly: true, employeeCodes: [] },
};
const employee: HrmEmployee = {
  sourceId: 'employee-1', code: '001', fullName: 'Nhân sự thử', companyCode: 'C01', departmentCode: 'P01',
  position: 'Nhân viên', status: 'Đang làm việc', phone: '0987654321', email: 'new@example.test', joinedDate: '2026-01-01',
};

describe('HRM employee directory', () => {
  it('limits synchronization to a Fleet system Admin', () => {
    const actor = { id: 1, role: Role.SUPER_ADMIN, unit: '', application: Application.FLEET, code: 'ADMIN' };
    expect(() => assertEmployeeDirectoryAdmin(actor)).not.toThrow();
    expect(() => assertEmployeeDirectoryAdmin({ ...actor, code: 'QLTH-1' })).toThrow(ForbiddenException);
    expect(() => assertEmployeeDirectoryAdmin({ ...actor, application: Application.UNIT_DISPATCH })).toThrow(ForbiddenException);
    expect(() => assertEmployeeDirectoryAdmin({ ...actor, role: Role.FARM_MANAGER })).toThrow(ForbiddenException);
  });

  const savedState = () => ({
    companies: [{ id: 10, code: 'C01', name: 'Pháp nhân thử' }], departments: [],
    employees: [{ id: 1, updatedAt: new Date('2026-12-01T00:00:00Z'), empCode: '001', fullName: employee.fullName, status: 'Đang làm việc', phone: null,
      email: 'existing@example.test', joinedDate: null, position: 'Chức danh cũ', softwareRole: 'A04', complex: 'KM', isFleetDriver: false,
      hrmLink: { sourceId: employee.sourceId, companyId: 10, departmentId: null, lastSyncedAt: null, sourceStatus: null } }],
  });
  it('updates only the retirement state of an already linked employee excluded from future imports', () => {
    const state = savedState();
    const retired = { ...employee, code: 'CHANGED', fullName: 'Tên đang đối chiếu', status: 'Đã nghỉ việc' };
    const plan = buildHrmPlan(directory, [retired], state, undefined, new Set([employee.sourceId]));
    expect(plan.employees).toEqual([{
      id: 1, code: state.employees[0].empCode, fields: { status: 'Đã nghỉ việc' },
      link: { sourceId: employee.sourceId, sourceStatus: 'Đã nghỉ việc' },
    }]);
    expect(plan.resigned).toBe(1);
    expect(buildHrmPlan(directory, [retired], { ...state, employees: [] }, undefined, new Set([employee.sourceId])).employees).toEqual([]);
  });

  it('updates source-owned values and keeps Fleet software roles out of the sync fields', () => {
    const plan = buildHrmPlan(directory, [{ ...employee, status: 'Đã nghỉ việc', position: 'Chức danh HRM mới' }], savedState());
    expect(plan.employees[0].fields).toMatchObject({ email: employee.email, status: 'Đã nghỉ việc', position: 'Chức danh HRM mới' });
    expect(plan.employees[0].fields).not.toHaveProperty('softwareRole');
    expect(plan.resigned).toBe(1);
    expect(plan.counts.employees.fill).toBe(1);
  });
  it('matches the stable HRM identity after a code and name change, but rejects a code owned by someone else', () => {
    const state = savedState();
    const changed = { ...employee, code: 'HRM-002', fullName: 'Họ tên đã sửa' };
    expect(buildHrmPlan(directory, [changed], state).employees[0]).toMatchObject({ id: 1, code: 'HRM-002', fields: { fullName: changed.fullName } });
    state.employees.push({ ...state.employees[0], id: 2, empCode: 'HRM-002', hrmLink: { ...state.employees[0].hrmLink, sourceId: 'other' } });
    const conflict = buildHrmPlan(directory, [changed], state);
    expect(conflict.employees).toHaveLength(0);
    expect(conflict.reviews[0].reason).toContain('danh tính');
  });
  it('skips duplicate identities and treats HRM titles as information rather than granting roles', () => {
    const state = { companies: [], departments: [], employees: [] };
    expect(buildHrmPlan(directory, [employee, { ...employee, sourceId: 'employee-2' }], state).employees).toHaveLength(0);
    const manager = buildHrmPlan(directory, [{ ...employee, position: 'Trưởng cơ giới XN' }], state);
    expect(manager.employees[0].fields.position).toBe('Trưởng cơ giới XN');
    expect(manager.employees[0].fields).not.toHaveProperty('softwareRole');
  });
  it('does not infer resignation from missing or unknown source status', () => {
    const state = savedState();
    expect(buildHrmPlan(directory, [], state).reviews[0].reason).toContain('không tự kết luận nghỉ việc');
    const unknown = buildHrmPlan(directory, [{ ...employee, status: '' }], state);
    expect(unknown.employees).toHaveLength(0);
    expect(unknown.reviews[0].reason).toContain('trạng thái làm việc hợp lệ');
    expect(state.employees[0].status).toBe('Đang làm việc');
  });
  it('keeps linked personnel outside the job filter intact without reporting their HRM identity as missing', () => {
    const state = savedState();
    const plan = buildHrmPlan(directory, [], state, new Set([employee.sourceId]));
    expect(plan.employees).toHaveLength(0);
    expect(plan.reviews).not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'employees' })]));
  });
  it('keeps the saved department when HRM sends an unmapped source department', () => {
    const state = savedState(); state.employees[0].hrmLink.departmentId = 'saved-department';
    const plan = buildHrmPlan(directory, [{ ...employee, departmentCode: null, sourceDepartmentId: 'unmapped-source' }], state);
    expect(plan.employees[0].link.departmentCode).toBeUndefined();
    expect(plan.reviews[0].reason).toContain('giữ liên kết phòng ban cũ');
  });

  it('filters all records in the configured company by job or department, including other nationalities and resigned staff', async () => {
    const original = { ...process.env };
    Object.assign(process.env, { VE_PHEP_URL: 'https://hrm.example.test/employees', VE_PHEP_API_KEY: 'fixture', VE_PHEP_SECRECT_KEY: 'fixture' });
    const matching = { id: 'fixture-1', maNV: '001', name: 'Nhân sự thử', quocTich: ' VIỆT NAM ', congTy: 'company-1',
      phongBanIdHrm: 'department-1', hrmCode: 'C01.A', trangThai: 'Đang làm việc' };
    const sourceDirectory = { ...directory,
      departments: [...directory.departments, { code: 'P02', name: 'Phòng Kế hoạch & KPI', active: true, companyCode: null },
        { code: 'P03', name: 'Ban Lãnh đạo', active: true, companyCode: null }],
      aliases: [...directory.aliases, { sourceId: 'department-2', code: 'P02', active: true }, { sourceId: 'department-3', code: 'P03', active: true }],
      scope: { ...directory.scope, activeOnly: false },
    };
    const rows = [
      { ...matching, chucVu: 'Nhân viên lái xe' },
      { ...matching, id: 'fixture-2', quocTich: '', chucVu: 'Nhân viên Bảo trì, sửa chữa MMTB', trangThai: 'Nghỉ việc' },
      { ...matching, id: 'fixture-3', quocTich: 'Campuchia', chucVu: 'Nhân viên Vận hành máy kéo', hrmCode: 'C01.AB' },
      { ...matching, id: 'fixture-4', chucVu: 'Công nhân Vận hành máy sản xuất ống nhựa' },
      { ...matching, id: 'fixture-5', chucVu: 'Nhân viên', phongBanIdHrm: 'department-2' },
      { ...matching, id: 'fixture-6', chucVu: 'Nhân viên', phongBanIdHrm: 'department-3' },
      { ...matching, id: 'fixture-7', chucVu: 'Phó Giám đốc Ban Ô tô, Cơ giới, PTVC & Xếp dỡ' },
      { ...matching, id: 'fixture-8', chucVu: 'Công nhân xén nải' },
      { ...matching, id: 'fixture-9', chucVu: 'Chuyên viên Kế hoạch & QLDL nhân sự' },
      { ...matching, id: 'fixture-10', chucVu: 'Chuyên viên QL Cơ giới Sản xuất Chăn nuôi' },
      { ...matching, id: 'fixture-11', chucVu: 'Chuyên viên Kế hoạch Cơ giới' },
    ];
    const upstream = jest.fn(async (_url: URL) => new Response(JSON.stringify({ count: rows.length, items: rows })));
    try {
      const result = await fetchHrmEmployees(sourceDirectory, upstream as typeof fetch);
      expect(result.rows.map(row => [row.sourceId, row.personnelGroup])).toEqual([
        ['fixture-1', 'DRIVING'], ['fixture-2', 'MECHANICAL'], ['fixture-3', 'DRIVING'], ['fixture-5', 'PLANNING_KPI'],
        ['fixture-6', 'LEADERSHIP'], ['fixture-7', 'MECHANICAL'], ['fixture-10', 'MECHANICAL'], ['fixture-11', 'PLANNING_KPI'],
      ]);
      expect(result.rows[1]).toMatchObject({ status: 'Đã nghỉ việc', departmentCode: 'P01' });
      expect(result.excludedSourceIds).toEqual(new Set(['fixture-4', 'fixture-8', 'fixture-9']));
      const expanded = await fetchHrmEmployees(sourceDirectory, upstream as typeof fetch, { includeAll: true,
        titleOverrides: new Map([['nhân viên lái xe', false], ['công nhân xén nải', true]]),
      });
      expect(expanded.allRows).toHaveLength(rows.length);
      expect(expanded.rows.map(row => row.sourceId)).toContain('fixture-8');
      expect(expanded.rows.map(row => row.sourceId)).not.toContain('fixture-1');
      expect(upstream.mock.calls[0][0].searchParams.get('congTy')).toBe('company-1');
      expect(upstream.mock.calls[0][0].searchParams.has('trangThai')).toBe(false);
      rows.splice(0, 1, { ...rows[0], congTy: 'company-other' });
      await expect(fetchHrmEmployees(sourceDirectory, upstream as typeof fetch)).rejects.toThrow('ngoài phạm vi');
    } finally {
      process.env = original;
    }
  });
});
