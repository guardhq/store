import { createAppLogger, type Logger } from '../shared/logger';
import type { BotConfig } from '../shared/config';
import { shardId } from '@guardhq/framework';
import type { BotEnv } from '../shared/env';


/** The bot's logger, set up from its env and config */
export function createBotLogger(env: BotEnv, config: Pick<BotConfig, 'locale' | 'timezone'>): Logger {
  return createAppLogger({
    debug: env.CHALK_DEBUG,
    timestamps: env.CHALK_TIMESTAMPS && { locale: config.locale, timeZone: config.timezone },
    file: env.CHALK_FILE,
    webhook: env.CHALK_WEBHOOK,
    shard: shardId,
  });
}
