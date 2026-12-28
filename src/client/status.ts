import { sample } from '../shared/utils/collections';
import type { BotConfig } from '../shared/config';
import { onEveryShard } from '@guardhq/framework';
import type { Logger } from '../shared/logger';
import type { Client } from 'discord.js';


const rounded = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1, roundingMode: 'floor' });

/** Shows one of the statuses at random, with `{servers}` and `{members}` counted on every shard */
export async function rotateStatus(
  client: Client<true>,
  { statuses, communityGuildId }: Pick<BotConfig, 'statuses' | 'communityGuildId'>,
  logger: Logger,
) {
  const status = sample(statuses);
  if (!status) return;

  let { name } = status;
  if (/\{(servers|members)\}/.test(name)) {
    try {
      const counts = await onEveryShard(
        client,
        (shard, guildId) => {
          const guilds = guildId ? shard.guilds.cache.filter((guild) => guild.id === guildId) : shard.guilds.cache;
          return [shard.guilds.cache.size, guilds.reduce((sum, guild) => sum + guild.memberCount, 0)];
        },
        communityGuildId,
      );
      const total = (index: number) => rounded.format(counts.reduce((sum, count) => sum + count[index]!, 0));
      name = name.replace('{servers}', total(0)).replace('{members}', total(1));
    } catch (error) {
      return logger.debug("Kept the status: couldn't count across shards.", error);
    }
  }
  client.user.setActivity({ ...status, name });
}
