export const lastDate = '9999-12-31';
const monthLengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isLeapYear(year: number): boolean {
  if (!Number.isInteger(year) || year < 1 || year > 9999) throw new RangeError('Invalid year');
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInMonth(year: number, month: number): number {
  const leap = isLeapYear(year);
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError('Invalid month');
  return month === 2 && leap ? 29 : monthLengths[month - 1]!;
}

function parseDate(date: unknown) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new RangeError('Expected YYYY-MM-DD');
  }
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8));
  const length = daysInMonth(year, month);
  if (day < 1 || day > length) throw new RangeError('Invalid day');
  return { year, month, day, length };
}

export function nextDate(date: string): string {
  const { year, month, day, length } = parseDate(date);
  if (date === lastDate) throw new RangeError('Date exceeds 9999-12-31');
  if (day < length) return date.slice(0, 8) + String(day + 1).padStart(2, '0');
  if (month < 12) return date.slice(0, 5) + String(month + 1).padStart(2, '0') + '-01';
  return String(year + 1).padStart(4, '0') + '-01-01';
}

// Completed years plus the days within the current year, independent of time zones.
function ordinal(date: string): number {
  const { year, month, day } = parseDate(date);
  const years = year - 1;
  let days = years * 365 + Math.floor(years / 4) - Math.floor(years / 100) + Math.floor(years / 400);
  for (let m = 1; m < month; m++) days += daysInMonth(year, m);
  return days + day;
}

export function elapsedDays(start: string, end: string): number {
  return ordinal(end) - ordinal(start);
}
