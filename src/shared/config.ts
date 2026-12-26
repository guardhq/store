import type { ActivityOptions } from 'discord.js';
import type { BotEnv } from './env';


export interface BotConfigOptions {
  /** The production prefix. Other stages use `-` */
  prefix: string;
  /** Statuses to rotate. `{servers}` and `{members}` become counts across every shard */
  statuses: readonly ActivityOptions[];
  /** The server `{members}` counts. Every server when it's not set */
  communityGuildId?: string;
  timezone?: string;
  locale?: string;
}

export function createConfig(env: BotEnv, options: BotConfigOptions) {
  const isDevelopment = env.NODE_ENV === 'development';
  const isProduction = env.NODE_ENV === 'production';
  return {
    stage: env.NODE_ENV,
    isDevelopment,
    isProduction,
    prefix: isProduction ? options.prefix : '-',
    devGuildIds: env.DEV_GUILD_IDS,
    developerIds: env.DEVELOPER_IDS,
    evalAccessCode: env.EVAL_CODE ?? null,
    presenceIntent: env.PRESENCE_INTENT ?? false,
    timezone: options.timezone ?? 'Asia/Kolkata',
    locale: options.locale ?? 'en-IN',
    communityGuildId: options.communityGuildId ?? null,
    statuses: options.statuses,
    cache: { settingsTtl: 600 },
    shutdownTimeoutMs: 10_000,
  } as const;
}

export type BotConfig = ReturnType<typeof createConfig>;
