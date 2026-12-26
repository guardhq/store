import type { UiEmojiKey } from '../../emojis/types';
import { uiEmojis } from '../../emojis/EmojiStore';


export function onOff(value: boolean | null | undefined): string {
  const { spaced } = uiEmojis();
  return value ? `**${spaced.checkGreen}On**` : `**${spaced.crossRed}Off**`;
}

export function checkEmoji(value: boolean | null | undefined): string {
  const { emojis } = uiEmojis();
  return value ? emojis.checkGreen : emojis.crossRed;
}

export function leadGap(value: string): string {
  const lead = /^\**(<a?:\w+:\d+>)/.exec(value)?.[1];
  return lead ? uiEmojis().gap(lead) : ' ';
}

export function branch(lines: readonly string[]): string {
  const { emojis } = uiEmojis();
  return lines
    .map((line, index) => `${index === lines.length - 1 ? emojis.stem3 : emojis.stem2}${leadGap(line)}${line}`)
    .join('\n');
}

export function mentionList(
  ids: readonly string[],
  kind: 'role' | 'channel' | 'user',
  max = 40,
  empty = '*none*',
): string {
  if (!ids.length) return empty;
  const format =
    kind === 'role'
      ? (id: string) => `<@&${id}>`
      : kind === 'channel'
        ? (id: string) => `<#${id}>`
        : (id: string) => `<@${id}>`;
  const shown = ids.slice(0, max).map(format).join(', ');
  return ids.length > max ? `${shown} and ${ids.length - max} more` : shown;
}

export function listSummary(items: readonly { enabled: boolean }[], empty: string, on = 'on', off = 'off') {
  if (!items.length) return empty;
  const count = items.filter((i) => i.enabled).length;
  return `${count} ${on} · ${items.length - count} ${off}`;
}

export const plural = (count: number, word: string, many = `${word}s`) =>
  `${count.toLocaleString('en')} ${count === 1 ? word : many}`;

const numberKey = (n: number) => (Number.isInteger(n) && n >= 1 && n <= 25 ? (`number${n}` as UiEmojiKey) : null);

export function numberEmoji(n: number): string | null {
  const key = numberKey(n);
  return key && uiEmojis().emojis[key];
}

export function rowNumber(n: number): string {
  const key = numberKey(n);
  return key ? uiEmojis().spaced[key] : `\`${n}\` `;
}
