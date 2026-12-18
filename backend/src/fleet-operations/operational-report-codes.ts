export const REPORT_CODES = ['BC01', 'BC02', 'BC03', 'BC04', 'BC05', 'BC06', 'BC07', 'BC08', 'BC09', 'BC10'] as const;
export type ReportCode = typeof REPORT_CODES[number];
const mechanics = REPORT_CODES.filter(code => code !== 'BC09');
const byGroup: Record<string, readonly ReportCode[]> = {
  A01: ['BC01', 'BC02', 'BC04', 'BC06', 'BC07', 'BC08', 'BC09'],
  A02: mechanics, A03: mechanics,
  A04: ['BC02', 'BC03', 'BC05', 'BC10'],
  A05: [],
};
export function operationalReportCodes(group?: string): readonly ReportCode[] {
  return byGroup[group?.split('_')[0] || ''] ?? REPORT_CODES;
}
