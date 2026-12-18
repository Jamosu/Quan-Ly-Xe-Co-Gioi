import { apiClient } from './client';

export type DirectoryEntry = {
  id: number | string; code: string; name: string; createdAt?: string | null; updatedAt?: string | null;
  createdUser?: string | null; updatedUser?: string | null; status?: string; company?: string | null; shared?: boolean; enabled?: boolean;
  hrmConnected?: boolean;
};
export type EmployeeDirectory = {
  lastSyncedAt?: string | null; companies: DirectoryEntry[]; departments: DirectoryEntry[];
  titles?: HrmTitle[];
  titleSnapshotAt?: string;
  links: { employeeId: number; companyId: number | null; departmentId: string | null; positionEnabled?: boolean; departmentEnabled?: boolean; companyEnabled?: boolean }[];
  employeeSettings?: { employeeId: number; enabled: boolean; createdUser?: string | null; createdDate?: string | null;
    updatedUser?: string | null; updatedDate?: string | null }[];
};
export type HrmTitle = { id: string; name: string; total: number; visible: number; enabled: boolean;
  createdUser?: string; createdDate?: string; updatedUser?: string; updatedDate?: string };
export type HrmTitleEmployee = { id: string; code: string; fullName: string; position: string; status: string; company?: string; department?: string };
export type HrmPreview = {
  resigned?: number; previewId: string; expiresAt: string; scanned: number; excludedPersonnel: number; matched: number;
  counts: Record<'companies' | 'departments' | 'employees', { create: number; fill: number; unchanged: number; review: number }>;
  reviews: { kind: 'companies' | 'departments' | 'employees'; code: string; reason: string }[];
};

const base = '/catalogs/employees/hrm';
const unwrap = <T>(response: { data: T | { data: T } }): T => (response.data as { data?: T }).data ?? response.data as T;

export const employeeHrmApi = {
  async directory() { return unwrap<EmployeeDirectory>(await apiClient.get(base + '/directory')); },
  async titleEmployees(title: string, signal?: AbortSignal) {
    return unwrap<HrmTitleEmployee[]>(await apiClient.get(base + '/title-employees', { params: { title }, signal }));
  },
  async setTitle(title: string, enabled: boolean) { return unwrap<Pick<HrmTitle, 'enabled'>>(await apiClient.patch(base + '/titles', { title, enabled })); },
  async setDepartment(id: string | number, enabled: boolean) {
    return unwrap<Pick<HrmTitle, 'enabled'>>(await apiClient.patch(`${base}/departments/${encodeURIComponent(String(id))}/enabled`, { enabled }));
  },
  async setCompany(code: string, enabled: boolean) {
    return unwrap<Pick<HrmTitle, 'enabled'>>(await apiClient.patch(`${base}/companies/${encodeURIComponent(code)}/enabled`, { enabled }));
  },
  async setEmployee(id: number, enabled: boolean) {
    return unwrap<Pick<HrmTitle, 'enabled'>>(await apiClient.patch(`${base}/employees/${id}/enabled`, { enabled }));
  },
  async preview() { return unwrap<HrmPreview>(await apiClient.post(base + '/preview')); },
  async apply(previewId: string) { return unwrap<Pick<HrmPreview, 'counts'>>(await apiClient.post(base + '/apply', { previewId })); },
};
