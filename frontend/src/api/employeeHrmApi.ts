import { apiClient } from './client';

export type DirectoryEntry = {
  id: number | string; code: string; name: string; createdAt: string; updatedAt: string;
  createdUser?: string | null; updatedUser?: string | null; status?: string; company?: string | null; shared?: boolean;
};
export type EmployeeDirectory = {
  companies: DirectoryEntry[]; departments: DirectoryEntry[];
  links: { employeeId: number; companyId: number | null; departmentId: string | null }[];
};
export type HrmPreview = {
  previewId: string; expiresAt: string; scanned: number; excludedNationality: number; matched: number;
  counts: Record<'companies' | 'departments' | 'employees', { create: number; fill: number; unchanged: number; review: number }>;
  reviews: { kind: 'companies' | 'departments' | 'employees'; code: string; reason: string }[];
};

const base = '/catalogs/employees/hrm';
const unwrap = <T>(response: { data: T | { data: T } }): T => (response.data as { data?: T }).data ?? response.data as T;

export const employeeHrmApi = {
  async directory() { return unwrap<EmployeeDirectory>(await apiClient.get(base + '/directory')); },
  async preview() { return unwrap<HrmPreview>(await apiClient.post(base + '/preview')); },
  async apply(previewId: string) { return unwrap<Pick<HrmPreview, 'counts'>>(await apiClient.post(base + '/apply', { previewId })); },
};
