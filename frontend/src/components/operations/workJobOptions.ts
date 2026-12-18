import type { SelectOption } from '../common/SearchableSelect';

type Job = { id: string; name: string; code: string; parentCode?: string | null; parentName?: string | null };

export function workJobOptions(jobs: Job[], display: 'name' | 'code' | 'both' = 'name'): SelectOption[] {
  const grouped = jobs.some(job => job.parentCode || job.parentName);
  return jobs.map(job => {
    const name = job.parentName?.trim() || job.parentCode || 'Chưa phân nhóm';
    return {
      value: job.id,
      label: display === 'code' ? job.code : display === 'both' ? job.code + ' — ' + job.name : job.name,
      subLabel: display === 'code' ? job.name : display === 'name' ? job.code : undefined,
      group: grouped ? { key: job.parentCode || name, label: name } : undefined,
      searchText: [job.parentCode, name].filter(Boolean).join(' '),
    };
  });
}
