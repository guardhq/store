import { Client, GuildBasedChannel, GuildMember, PermissionFlagsBits, PermissionResolvable, PermissionsBitField, Role } from 'discord.js';
import { canManageRole, canUseEmoji, formatPermissions, parseEmoji } from './discord';
import { DANGEROUS_PERMISSIONS } from './permissions';
import { UserError } from '../errors';
import { brand } from '../brand';


export function assertPermissions(member: GuildMember, permissions: PermissionResolvable, action: string) {
  if (member.id === member.guild.ownerId) return;
  const missing = member.permissions.missing(permissions);
  if (missing.length) throw new UserError(`You need ${formatPermissions(missing)} to ${action}.`);
}

export function grantablePermissions(me: GuildMember | null | undefined): bigint {
  if (!me) return 0n;
  return me.permissions.has(PermissionFlagsBits.Administrator) ? PermissionsBitField.All : me.permissions.bitfield;
}

export function roleProblem(role: Role): string | null {
  const me = role.guild.members.me;
  if (role.managed || role.id === role.guild.id) return `${role} can't be given by bots.`;
  if (!me || !canManageRole(me, role))
    return `I can't manage ${role}: it must be below my highest role, and I need **Manage Roles**.`;
  if (role.permissions.any([...DANGEROUS_PERMISSIONS]))
    return `${role} has moderation or admin permissions, so it can't be handed out automatically.`;
  return null;
}

export function assertAssignableRole(actor: GuildMember, role: Role) {
  const problem = roleProblem(role);
  if (problem) throw new UserError(problem);
  if (actor.id !== actor.guild.ownerId && !canManageRole(actor, role))
    throw new UserError(`You can't use ${role} here, as you can't manage it yourself.`);
}

export function memberCanPostIn(member: GuildMember, channel: GuildBasedChannel): boolean {
  const send = channel.isThread() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
  return channel.permissionsFor(member).has([PermissionFlagsBits.ViewChannel, send]);
}

export function assertCanPostIn(member: GuildMember, channelId: string | null) {
  const channel = channelId ? member.guild.channels.cache.get(channelId) : null;
  if (channel && !memberCanPostIn(member, channel))
    throw new UserError(`You can't send messages in ${channel} yourself, so you can't pick it here.`);
}

export function templateNeedsMentionEveryone(template: string): boolean {
  return /@(everyone|here)/.test(template);
}

export function memberCanPingRole(member: GuildMember, role: Role): boolean {
  return (
    (role.mentionable && role.id !== role.guild.id) ||
    member.id === member.guild.ownerId ||
    member.permissions.has(PermissionFlagsBits.MentionEveryone)
  );
}

export function assertCanPing(member: GuildMember, role: Role) {
  if (!memberCanPingRole(member, role))
    throw new UserError(`${role} isn't mentionable, so only members with **Mention Everyone** can make ${brand().name} ping it.`);
}

export function assertCanPingRoles(member: GuildMember, ids: readonly string[], current: readonly string[] = []) {
  for (const id of ids) {
    const role = member.guild.roles.cache.get(id);
    if (role && !current.includes(id)) assertCanPing(member, role);
  }
}

export function assertUsableEmoji(client: Client, value: string | null) {
  if (!value) return;
  if (!parseEmoji(value))
    throw new UserError("That isn't an emoji. Use one emoji like 🎉 or a server emoji like <:name:id>.");
  if (!canUseEmoji(client, value))
    throw new UserError(`I can't use ${value}. Server emojis have to be from a server I'm in.`);
}

export function assertCanSendPings(member: GuildMember, template: string | null, label: string) {
  if (!template) return;
  if (templateNeedsMentionEveryone(template) && !memberCanPingRole(member, member.guild.roles.everyone)) {
    throw new UserError(
      `The **${label}** message pings @everyone or @here: only members with **Mention Everyone** can save that.`,
    );
  }
  for (const [, roleId] of template.matchAll(/<@&(\d+)>/g)) {
    const role = member.guild.roles.cache.get(roleId!);
    if (role && !memberCanPingRole(member, role)) {
      throw new UserError(
        `The **${label}** message pings ${role}, which isn't mentionable. ` +
          'Only members with **Mention Everyone** can save that.',
      );
    }
  }
}

export function assertAssignableRoles(actor: GuildMember, ids: readonly string[]) {
  for (const id of ids) {
    const role = actor.guild.roles.cache.get(id);
    if (role) assertAssignableRole(actor, role);
  }
}
