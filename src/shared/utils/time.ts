const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

export const Seconds = { MINUTE, HOUR, DAY, WEEK, MONTH, YEAR } as const;

const UNIT_SECONDS = new Map(Object.entries({
  s: 1,
  sec: 1,
  secs: 1,
  second: 1,
  seconds: 1,
  m: MINUTE,
  min: MINUTE,
  mins: MINUTE,
  minute: MINUTE,
  minutes: MINUTE,
  h: HOUR,
  hr: HOUR,
  hrs: HOUR,
  hour: HOUR,
  hours: HOUR,
  d: DAY,
  day: DAY,
  days: DAY,
  w: WEEK,
  wk: WEEK,
  wks: WEEK,
  week: WEEK,
  weeks: WEEK,
  mo: MONTH,
  mon: MONTH,
  month: MONTH,
  months: MONTH,
  y: YEAR,
  yr: YEAR,
  yrs: YEAR,
  year: YEAR,
  years: YEAR,
}));

export function parseDuration(input: string): number | null {
  const text = input.trim().toLowerCase();
  if (!text.length) return null;
  if (/^\d+$/.test(text)) return Number(text);

  const pattern = /(\d+(?:\.\d+)?)\s*([a-z]+)/g;
  let total = 0;
  let consumed = '';

  for (const [part, amount, unit] of text.matchAll(pattern)) {
    const unitSeconds = UNIT_SECONDS.get(unit!);
    if (!unitSeconds) return null;
    total += Number(amount) * unitSeconds;
    consumed += part;
  }

  const leftover = text.replace(pattern, '').replace(/[\s,&]|and/g, '');
  if (!consumed.length || leftover.length) return null;
  return Math.round(total);
}

interface FormatDurationOptions {
  style?: 'long' | 'half' | 'short';
  mode?: 'default' | 'weeks' | 'full';
  spacer?: string;
  joiner?: string;
}

export function formatDuration(seconds: number, options: FormatDurationOptions = {}): string {
  const { style = 'long', mode = 'default', spacer = style === 'short' ? '' : ' ' } = options;
  const joiner = options.joiner ?? (style === 'short' ? ' ' : ', ');
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;

  const totalDays = Math.floor(total / DAY);
  const hours = Math.floor((total % DAY) / HOUR);
  const minutes = Math.floor((total % HOUR) / MINUTE);
  const secs = total % MINUTE;

  const parts: string[] = [];
  const push = (value: number, label: string, short: string) => {
    if (value <= 0) return;
    parts.push(`${value}${spacer}${style === 'short' ? short : `${label}${value > 1 ? 's' : ''}`}`);
  };

  if (mode === 'full') {
    push(Math.floor(totalDays / 365), 'year', 'y');
    push(Math.floor((totalDays % 365) / 30), 'month', 'mo');
    push((totalDays % 365) % 30, 'day', 'd');
  } else if (mode === 'weeks') {
    push(Math.floor(totalDays / 7), 'week', 'w');
    push(totalDays % 7, 'day', 'd');
  } else {
    push(totalDays, 'day', 'd');
  }
  push(hours, 'hour', 'h');
  push(minutes, style === 'half' ? 'min' : 'minute', 'm');
  push(secs, style === 'half' ? 'sec' : 'second', 's');

  if (!parts.length) return style === 'short' ? `0${spacer}s` : `0${spacer}${style === 'half' ? 'secs' : 'seconds'}`;
  return parts.join(joiner);
}

export function formatDurationInput(seconds: number): string {
  return formatDuration(seconds, { style: 'short', mode: 'weeks', spacer: '', joiner: ' ' });
}

type TimestampStyle = 'f' | 'F' | 'd' | 'D' | 't' | 'T' | 'R';

export function discordTimestamp(date: Date | number, style: TimestampStyle = 'f'): string {
  return `<t:${Math.floor(new Date(date).valueOf() / 1000)}:${style}>`;
}

export function isValidTimezone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export interface ZonedDate {
  year: number;
  month: number;
  day: number;
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export function zonedDate(date: Date, timeZone: string): ZonedDate {
  const parts = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: WEEKDAYS[parts.weekday ?? 'Sun'] ?? 0,
  };
}

function dayNumber(date: ZonedDate) {
  return Date.UTC(date.year, date.month - 1, date.day);
}

export function zonedMidnight(year: number, month: number, day: number, timeZone: string): Date {
  const target = Date.UTC(year, month - 1, day);
  const reached = (minute: number) => dayNumber(zonedDate(new Date(minute * 60_000), timeZone)) >= target;
  let low = target / 60_000 - 15 * 60;
  let high = target / 60_000 + 13 * 60;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (reached(mid)) high = mid;
    else low = mid;
  }
  return new Date(high * 60_000);
}

export function nextZonedMidnight(
  timeZone: string,
  matches: (date: ZonedDate) => boolean = () => true,
  from = new Date(),
): Date {
  const today = zonedDate(from, timeZone);
  for (let offset = 0; offset <= 400; offset++) {
    const candidate = new Date(Date.UTC(today.year, today.month - 1, today.day + offset));
    const date = {
      year: candidate.getUTCFullYear(),
      month: candidate.getUTCMonth() + 1,
      day: candidate.getUTCDate(),
      weekday: candidate.getUTCDay(),
    };
    if (!matches(date)) continue;
    const start = zonedMidnight(date.year, date.month, date.day, timeZone);
    if (start.valueOf() > from.valueOf()) return start;
  }
  throw new Error('No matching day within 400 days.');
}

export function isLeapYear(year: number) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
