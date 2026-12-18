const calendarFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });

// Compare calendar dates in the operating timezone; the expiry day is already due.
export const inspectionDaysRemaining = (expiry?: string, now = new Date()): number | null => {
  if (!expiry || !Number.isFinite(Date.parse(expiry))) return null;
  const calendarDay = (date: Date) => {
    const parts = calendarFormat.formatToParts(date);
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    return Date.UTC(value('year'), value('month') - 1, value('day'));
  };
  return Math.round((calendarDay(new Date(expiry)) - calendarDay(now)) / 86400000);
};

export const inspectionStatus = (expiry?: string, windowDays = 30, now = new Date()) => {
  const days = inspectionDaysRemaining(expiry, now);
  return days === null ? 'unknown' : days <= 0 ? 'overdue' : days <= windowDays ? 'expiring' : 'valid';
};
