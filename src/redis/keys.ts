/** The keys bots cache under. Bump a version when the shape of its value changes */
export const CacheKeys = {
  settings: (guildId: string, feature: string, version: number) => `settings:${guildId}:${feature}:v${version}`,
  list: (guildId: string, kind: string, version: number) => `list:${guildId}:${kind}:v${version}`,
  member: (guildId: string, memberId: string, version: number) => `member:${guildId}:${memberId}:v${version}`,
  screening: (memberKey: string) => `screening:${memberKey}`,
} as const;

export const CLEARABLE_NAMESPACES = ['settings:', 'list:', 'member:'] as const;
