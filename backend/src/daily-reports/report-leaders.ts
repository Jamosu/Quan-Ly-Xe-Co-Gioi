import { employed } from '../common/utils/unit-personnel';

const key = (value?: string | null) => (value || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');
export const isSampleReportLeader = (name?: unknown) => typeof name === 'string' && key(name).startsWith('[mẫu]');

export const reportLeaderRoleFilter = { OR: [{ isTeamLeader: true, isFleetDriver: true }] };

export function reportLeaderMatches(employee: { fullName: string; position?: string | null; status: string; isFleetDriver?: boolean; isTeamLeader?: boolean; complex?: string | null; team?: string | null; enterprise?: string | null }, unit: { complexCode: string; code: string; name: string }) {
  const hasLeaderRole = employee.isFleetDriver === true && employee.isTeamLeader === true;
  return hasLeaderRole && !isSampleReportLeader(employee.fullName) && employed(employee.status) && employee.complex === unit.complexCode
    && [employee.team, employee.enterprise].some(value => (value || '').split(' · ').some(name => [key(unit.name), key(unit.code)].includes(key(name))));
}
