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

  it('fills only blank fields and reports existing conflicting values', () => {
    const plan = buildHrmPlan(directory, [employee], {
      companies: [{ id: 10, code: 'C01', name: 'Tên trong Fleet' }],
      departments: [],
      employees: [{
        id: 1, empCode: '001', fullName: employee.fullName, status: 'Hoạt động', phone: null, email: 'existing@example.test',
        joinedDate: null, position: null, hrmLink: { sourceId: employee.sourceId, companyId: 50, departmentId: null },
      }],
    });
    expect(plan.companies).toEqual([]);
    expect(plan.departments).toHaveLength(1);
    expect(plan.employees).toEqual([{ id: 1, code: '001', fields: {
      phone: employee.phone, joinedDate: employee.joinedDate, position: employee.position,
    }, link: { sourceId: employee.sourceId, departmentCode: 'P01' } }]);
    expect(plan.reviews.find(row => row.kind === 'employees')?.reason).toContain('email, pháp nhân');
  });

  it('skips duplicate identities and leaves the operational assignment title for explicit assignment', () => {
    const state = { companies: [], departments: [], employees: [] };
    const duplicate = buildHrmPlan(directory, [employee, { ...employee, sourceId: 'employee-2' }], state);
    expect(duplicate.employees).toHaveLength(0);
    expect(duplicate.counts.employees.review).toBe(2);
    const manager = buildHrmPlan(directory, [{ ...employee, position: 'Trưởng cơ giới XN' }], state);
    expect(manager.employees[0].fields).not.toHaveProperty('position');
    expect(manager.reviews[0].reason).toContain('phân công vận hành');
  });

  it('applies the same company and department scope and accepts Vietnamese nationality only', async () => {
    const original = { ...process.env };
    Object.assign(process.env, { VE_PHEP_URL: 'https://hrm.example.test/employees', VE_PHEP_API_KEY: 'fixture', VE_PHEP_SECRECT_KEY: 'fixture' });
    const matching = { id: 'fixture-1', maNV: '001', name: 'Nhân sự thử', quocTich: ' VIỆT NAM ', congTy: 'company-1',
      phongBanIdHrm: 'department-1', hrmCode: 'C01.A', trangThai: 'Đang làm việc' };
    const rows = [matching, { ...matching, id: 'fixture-2', quocTich: '' },
      { ...matching, id: 'fixture-3', quocTich: 'Campuchia' }, { ...matching, id: 'fixture-4', hrmCode: 'C01.AB' }];
    const upstream = jest.fn(async (_url: URL) => new Response(JSON.stringify({ count: rows.length, items: rows })));
    try {
      const result = await fetchHrmEmployees(directory, upstream as typeof fetch);
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]).toMatchObject({ code: '001', departmentCode: 'P01' });
      expect(result.excludedNationality).toBe(2);
      expect(upstream.mock.calls[0][0].searchParams.get('congTy')).toBe('company-1');
      expect(upstream.mock.calls[0][0].searchParams.get('trangThai')).toBe('Đang làm việc');
      rows.splice(0, 1, { ...matching, congTy: 'company-other' });
      await expect(fetchHrmEmployees(directory, upstream as typeof fetch)).rejects.toThrow('ngoài phạm vi');
    } finally {
      process.env = original;
    }
  });
});
