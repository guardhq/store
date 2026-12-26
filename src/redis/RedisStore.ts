import { createRedisClient, type RedisClient, type RedisStoreOptions } from './client';
import { SingleFlight, withTimeout } from '../shared/utils/async';
import type { Logger } from '../shared/logger';
import { TtlStore } from '../ttl/TtlStore';
import { randomUUID } from 'node:crypto';


interface Boxed<T> {
  v: T | null;
}

const RELEASE_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

export type ReleaseLock = () => Promise<void>;

export class RedisStore {
  public readonly client: RedisClient;
  private readonly logger: Logger;
  private readonly clearOnReconnect: readonly string[];
  private readonly loads = new SingleFlight<string, unknown>();
  private readonly versions = new TtlStore<string, number>(60_000, 100_000);
  private readonly localLocks = new Map<string, { token: string; expiresAt: number }>();
  private readonly prefix: string;
  private reportedDown = false;
  private wasConnected = false;

  constructor(options: RedisStoreOptions) {
    this.prefix = options.prefix;
    this.logger = options.logger;
    this.clearOnReconnect = options.clearOnReconnect ?? [];
    this.client = createRedisClient(options);
    this.registerListeners();
  }

  get ready(): boolean {
    return this.client.isReady;
  }

  async connect(timeoutMs = 5_000) {
    const connecting = this.client.connect().then(
      () => true,
      (error: unknown) => {
        this.logger.error('Redis connection failed.', error);
        return false;
      },
    );
    const connected = await withTimeout(connecting, timeoutMs, false);
    if (!connected) this.logger.warn('Redis is not reachable yet, continuing without the cache.');
  }

  async disconnect() {
    if (!this.client.isOpen) return;
    try {
      await this.client.close();
    } catch {
      this.client.destroy();
    }
  }

  async get<T>(key: string): Promise<T | null> {
    if (!this.ready) return null;
    try {
      const value = await this.client.get(key);
      return value === null ? null : (JSON.parse(value) as T);
    } catch (error) {
      this.logger.debug(`GET ${key} failed.`, error);
      return null;
    }
  }

  async set(key: string, value: unknown, ttlSeconds?: number): Promise<boolean> {
    this.bump(key);
    return this.write(key, value, ttlSeconds);
  }

  private bump(...keys: string[]) {
    for (const key of keys) this.versions.set(key, (this.versions.get(key) ?? 0) + 1);
  }

  private async write(key: string, value: unknown, ttlSeconds?: number): Promise<boolean> {
    if (!this.ready) return false;
    try {
      const payload = JSON.stringify(value);
      if (ttlSeconds && ttlSeconds > 0)
        await this.client.set(key, payload, { expiration: { type: 'EX', value: ttlSeconds } });
      else await this.client.set(key, payload);
      return true;
    } catch (error) {
      this.logger.debug(`SET ${key} failed.`, error);
      return false;
    }
  }

  async delete(...keys: string[]): Promise<number> {
    this.bump(...keys);
    if (!this.ready || !keys.length) return 0;
    try {
      return await this.client.unlink(keys);
    } catch (error) {
      this.logger.debug(`UNLINK ${keys.join(', ')} failed.`, error);
      return 0;
    }
  }

  getOrLoad<T>(
    key: string,
    ttlSeconds: number,
    load: () => Promise<T | null>,
    parse?: (cached: unknown) => T,
  ): Promise<T | null> {
    return this.loads.run(key, async () => {
      const cached = await this.get<Boxed<unknown>>(key);
      if (cached && typeof cached === 'object' && 'v' in cached) {
        if (cached.v === null || !parse) return cached.v as T | null;
        try {
          return parse(cached.v);
        } catch {
          // A cached value in an old shape: load it again below
        }
      }

      const version = this.versions.get(key) ?? 0;
      const value = await load();
      if ((this.versions.get(key) ?? 0) === version) await this.write(key, { v: value } satisfies Boxed<T>, ttlSeconds);
      return value;
    }) as Promise<T | null>;
  }

  async setIfAbsent(key: string, value: string, ttlMs: number): Promise<boolean | null> {
    if (!this.ready) return null;
    try {
      const reply = await this.client.set(key, value, { condition: 'NX', expiration: { type: 'PX', value: ttlMs } });
      return reply === 'OK';
    } catch (error) {
      this.logger.debug(`SET NX ${key} failed.`, error);
      return null;
    }
  }

  async getRaw(key: string): Promise<string | null> {
    if (!this.ready) return null;
    try {
      const value = await this.client.get(key);
      return value === null ? null : String(value);
    } catch {
      return null;
    }
  }

  async lock(name: string, ttlMs: number): Promise<ReleaseLock | null> {
    const key = `lock:${name}`;
    const token = randomUUID();
    const acquired = await this.setIfAbsent(key, token, ttlMs);

    if (acquired === null) {
      const now = Date.now();
      if ((this.localLocks.get(key)?.expiresAt ?? 0) > now) return null;
      for (const [name, lock] of this.localLocks) if (lock.expiresAt <= now) this.localLocks.delete(name);
      this.localLocks.set(key, { token, expiresAt: now + ttlMs });
      return async () => {
        if (this.localLocks.get(key)?.token === token) this.localLocks.delete(key);
      };
    }
    if (!acquired) return null;

    return async () => {
      if (!this.ready) return;
      await this.client
        .eval(RELEASE_SCRIPT, { keys: [key], arguments: [token] })
        .catch((error: unknown) => this.logger.debug(`Releasing ${key} failed.`, error));
    };
  }

  async clearNamespaces(namespaces: readonly string[]): Promise<number> {
    if (!this.ready) return 0;
    let deleted = 0;

    for (const namespace of namespaces) {
      const match = `${this.prefix}${namespace}`.replace(/[*?[\]\\]/g, '\\$&') + '*';
      for await (const keys of this.client.scanIterator({ MATCH: match, COUNT: 500 })) {
        if (!keys.length) continue;
        deleted += await this.client.unlink(keys.map((key) => String(key).slice(this.prefix.length)));
      }
    }
    return deleted;
  }

  private registerListeners() {
    this.client.on('ready', () => {
      this.reportedDown = false;
      this.logger.log(this.logger.bGreen('[CONNECTED]'), 'Established connection to Redis.');
      if (this.wasConnected && this.clearOnReconnect.length)
        void this.clearNamespaces(this.clearOnReconnect).catch((error: unknown) =>
          this.logger.warn('Clearing the cache after a reconnect failed.', error),
        );
      this.wasConnected = true;
    });
    this.client.on('end', () => {
      this.logger.log(this.logger.bRed('[DISCONNECTED]'), 'Connection to Redis closed.');
    });
    this.client.on('error', (error: Error) => {
      if (this.reportedDown) return this.logger.debug('Redis error.', error);
      this.reportedDown = true;
      this.logger.log(
        this.logger.bRed('[UNAVAILABLE]'),
        `Lost connection to Redis, retrying in the background. (${error.message})`,
      );
    });
  }
}
