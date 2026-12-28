import { randomInt } from 'node:crypto';


const ALPHANUMERIC = 'abcdefghijklmnopqrstuvwxyz0123456789';

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function titleCase(text: string): string {
  return text.replace(/[\p{L}\p{N}_]\S*/gu, (word) => capitalize(word.toLowerCase()));
}

export function truncate(text: string, maxLength: number, suffix = '…'): string {
  if (text.length <= maxLength) return text;
  if (maxLength <= suffix.length) return suffix.slice(0, Math.max(0, maxLength));
  let cut = maxLength - suffix.length;
  if (/[\uD800-\uDBFF]/.test(text[cut - 1]!)) cut--;
  const open = text.lastIndexOf('<', cut - 1);
  if (open !== -1 && cut - open < 64 && text.indexOf('>', open) >= cut) cut = open;
  return text.slice(0, cut) + suffix;
}

export function chunkString(text: string, size: number): string[] {
  if (!(size >= 1)) throw new RangeError(`chunk size must be at least 1, got ${size}`);
  const chunks: string[] = [];
  for (let start = 0; start < text.length; start += chunks.at(-1)!.length) {
    const end = start + size;
    const splitsEmoji = size > 1 && end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!);
    chunks.push(text.slice(start, splitsEmoji ? end - 1 : end));
  }
  return chunks;
}

export function randomId(length = 8): string {
  let id = '';
  for (let i = 0; i < length; i++) id += ALPHANUMERIC[randomInt(ALPHANUMERIC.length)];
  return id;
}

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function splitList(input: string | null | undefined, separator: string | RegExp = ','): string[] {
  if (!input) return [];
  return [
    ...new Set(
      input
        .split(separator)
        .map((item) => item.replace(/\s+/g, ' ').trim())
        .filter(Boolean),
    ),
  ];
}

export function ordinal(value: number): string {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = Math.abs(value) % 100;
  return `${value}${suffixes[(v - 20) % 10] ?? suffixes[v] ?? suffixes[0]}`;
}

export function compactNumber(value: number): string {
  const units = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ] as const;
  for (const [size, unit] of units) {
    if (Math.abs(value) >= size) return `${(Math.floor((value / size) * 10) / 10).toString()}${unit}`;
  }
  return String(value);
}

export function formatCount(value: number): string {
  return value < 100_000 ? Math.round(value).toLocaleString('en-US') : compactNumber(Math.round(value));
}

export function formatHours(seconds: number): string {
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m`;
  const hours = seconds / 3_600;
  if (hours < 10) return `${Number(hours.toFixed(1))}h`;
  return `${formatCount(Math.round(hours))}h`;
}

export function parseHexColor(input: string | null | undefined): `#${string}` | null {
  const value = input?.trim().replace(/^#/, '') ?? '';
  if (/^[0-9a-f]{3}$/i.test(value))
    return `#${[...value]
      .map((c) => c + c)
      .join('')
      .toUpperCase()}`;
  if (/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return `#${value.toUpperCase()}`;
  return null;
}

export function isImageUrl(value: string | null | undefined): value is string {
  const url = value?.trim() ?? '';
  return /^(https?|attachment):\/\/\S+$/i.test(url) && URL.canParse(url);
}
