import { type APIInteractionGuildMember, cleanCodeBlockContent, Client, DiscordAPIError, escapeMarkdown, Guild, GuildMember, PermissionFlagsBits, PermissionsBitField, PermissionsString, RESTJSONErrorCodes, Role, User } from 'discord.js';
import { truncate } from './strings';


const SNOWFLAKE = /^\d{17,20}$/;

export function isSnowflake(value: string | null | undefined): value is string {
  return !!value && SNOWFLAKE.test(value);
}

export function formatUser(user: Pick<User, 'bot' | 'tag' | 'username'>): string {
  return user.bot ? escapeMarkdown(user.tag) : `@${escapeMarkdown(user.username)}`;
}

export function inlineCode(content: string, padded = false): string {
  const space = padded ? ' ' : '';
  return `\`${space}${content.replace(/`/g, 'ˋ')}${space}\``;
}

export function codeblock(content: string, language = '', max?: number): string {
  const body = cleanCodeBlockContent(content.length ? content : ' ');
  const shown = max === undefined ? body : truncate(body, max - language.length - 7);
  return `\`\`\`${language}\n${shown}\`\`\``;
}

export function colorToHex(color: number): `#${string}` {
  return `#${color.toString(16).padStart(6, '0').toUpperCase()}`;
}

export function canManageRole(member: GuildMember, role: Role): boolean {
  if (role.managed || role.id === role.guild.id) return false;
  if (!member.permissions.has(PermissionFlagsBits.ManageRoles)) return false;
  return member.roles.highest.comparePositionTo(role) > 0;
}

export function formatPermissions(permissions: readonly PermissionsString[] | bigint): string {
  const names = typeof permissions === 'bigint' ? new PermissionsBitField(permissions).toArray() : permissions;
  return names.map((name) => `\`${name.replace(/([a-z])([A-Z])/g, '$1 $2').replace('TTSM', 'TTS M')}\``).join(', ');
}

export function imageExtension(hash: string | null | undefined): 'gif' | 'png' {
  return hash?.startsWith('a_') ? 'gif' : 'png';
}

const EMOJI = [
  String.raw`<a?:\w{2,32}:\d{17,20}>`,
  String.raw`\p{Regional_Indicator}{2}`,
  String.raw`[0-9#*]\uFE0F?\u20E3`,
  String.raw`\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic}|[\u{E0020}-\u{E007F}])*`,
].join('|');

export function parseEmoji(input: string | null | undefined): string | null {
  const value = input?.trim();
  if (!value) return null;
  return new RegExp(`^(?:${EMOJI})$`, 'u').test(value) ? value : null;
}

export function parseEmojis(input: string | null | undefined): { emojis: string[]; rest: string } {
  const pattern = new RegExp(EMOJI, 'gu');
  const text = input ?? '';
  return {
    emojis: [...new Set(text.match(pattern) ?? [])],
    rest: text
      .replace(pattern, '')
      .replace(/[\s,]+/g, ' ')
      .trim(),
  };
}

export function channelNameAsStored(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, '-');
}

export async function membersById(guild: Guild, ids: readonly string[]): Promise<Map<string, GuildMember>> {
  const found = new Map<string, GuildMember>();
  const missing: string[] = [];
  for (const id of new Set(ids)) {
    const member = guild.members.cache.get(id);
    if (member) found.set(id, member);
    else missing.push(id);
  }
  for (let i = 0; i < missing.length; i += 100) {
    const fetched = await guild.members.fetch({ user: missing.slice(i, i + 100) }).catch(() => null);
    for (const member of fetched?.values() ?? []) found.set(member.id, member);
  }
  return found;
}

export async function changeRoles(
  member: GuildMember,
  roleIds: readonly string[],
  give: boolean,
  reason: string,
  onError?: (error: unknown) => void,
): Promise<string[]> {
  const changed: string[] = [];
  for (const id of roleIds) {
    if (member.roles.cache.has(id) === give) continue;
    try {
      await (give ? member.roles.add(id, reason) : member.roles.remove(id, reason));
      changed.push(id);
    } catch (error) {
      onError?.(error);
    }
  }
  return changed;
}

export function canUseEmoji(client: Client, emoji: string): boolean {
  const id = /^<a?:\w+:(\d+)>$/.exec(emoji)?.[1];
  return !id || client.emojis.cache.has(id) || !!client.application?.emojis.cache.has(id);
}

export function usableEmoji(client: Client, emoji: string | null | undefined): string | null {
  const parsed = parseEmoji(emoji);
  return parsed && canUseEmoji(client, parsed) ? parsed : null;
}

export function emojiObject(emoji: string) {
  const custom = /<(a)?:(\w+):(\d+)>/.exec(emoji);
  return custom ? { id: custom[3]!, name: custom[2]!, animated: !!custom[1] } : { name: emoji };
}

export function isDiscordError(error: unknown, ...codes: number[]): error is DiscordAPIError {
  return error instanceof DiscordAPIError && typeof error.code === 'number' && codes.includes(error.code);
}

export function isExpiredInteraction(error: unknown): boolean {
  return isDiscordError(
    error,
    RESTJSONErrorCodes.UnknownInteraction,
    RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged,
  );
}

export function memberRoleIds(member: GuildMember | APIInteractionGuildMember | null | undefined): string[] {
  if (!member) return [];
  return Array.isArray(member.roles) ? member.roles : [...member.roles.cache.keys()];
}
