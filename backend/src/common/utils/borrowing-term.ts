export const isLongBorrowing = (start: Date | string, end: Date | string) =>
  +new Date(end) - +new Date(start) > 7 * 86400000;
