import type { Logger } from '../shared/logger';
import { createClient } from 'redis';


export interface RedisStoreOptions {
  url: string;
  prefix: string;
  logger: Logger;
  /** Key prefixes wiped after a reconnect, since writes made while Redis was down never reached it */
  clearOnReconnect?: readonly string[];
}

export function createRedisClient({ url, prefix }: Pick<RedisStoreOptions, 'url' | 'prefix'>) {
  return createClient({
    url,
    RESP: 3,
    keyPrefix: prefix || undefined,
    disableOfflineQueue: true,
    commandOptions: { timeout: 2_000 },
    socket: {
      connectTimeout: 10_000,
      reconnectStrategy: (retries: number) => Math.min(retries * 250, 10_000) + Math.floor(Math.random() * 250),
    },
  });
}

export type RedisClient = ReturnType<typeof createRedisClient>;
