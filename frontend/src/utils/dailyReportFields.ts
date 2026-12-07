import { DISPATCH_REPORT_FIELDS } from './dispatchOrderReport';

export const DAILY_REPORT_FIELDS = DISPATCH_REPORT_FIELDS.filter(field => field.key !== 'actualHours');
