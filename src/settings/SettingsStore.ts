import type { SettingsFeature, SettingsOf } from './registry';
import type { RedisStore } from '../redis/RedisStore';
import { KeyedQueue } from '../shared/utils/async';
import { connectGuild } from '../prisma/helpers';
import type { SettingsChange } from './panel';
import { CacheKeys } from '../redis/keys';


interface SettingsTable {
  findUnique(args: { where: { id: string } }): Promise<unknown>;
  findMany(args: { where: Record<string, unknown> }): Promise<unknown[]>;
  upsert(args: { where: { id: string }; create: object; update: object }): Promise<unknown>;
}

export interface SettingsStoreOptions {
  /** The zod schema of each feature. It fills the defaults of what a server hasn't set */
  schemas: Readonly<Record<SettingsFeature, { parse(row: unknown): unknown }>>;
  /** The Prisma model of each feature, with the server's id as `id` */
  tables: Readonly<Record<SettingsFeature, unknown>>;
  /** How long settings stay cached (defaults to 10 minutes) */
  ttlSeconds?: number;
}

const CACHE_VERSION = 1;

/** Loads and saves each server's settings, cached in Redis. Changes to the same settings run one at a time */
export class SettingsStore {
  readonly #updates = new KeyedQueue<string>();
  readonly #schemas: Readonly<Record<string, { parse(row: unknown): unknown }>>;
  readonly #tables: Readonly<Record<string, unknown>>;
  readonly #cache: RedisStore;
  readonly #ttl: number;

  constructor(cache: RedisStore, { schemas, tables, ttlSeconds = 600 }: SettingsStoreOptions) {
    this.#cache = cache;
    this.#schemas = schemas;
    this.#tables = tables;
    this.#ttl = ttlSeconds;
  }

  async get<F extends SettingsFeature>(guildId: string, feature: F): Promise<SettingsOf<F>> {
    const settings = await this.#cache.getOrLoad(
      cacheKey(guildId, feature),
      this.#ttl,
      () => this.#load(guildId, feature),
      (cached) => this.#parse(feature, cached),
    );
    return settings ?? this.#parse(feature, { id: guildId });
  }

  /** Every server's settings of a feature that match `where` */
  async all<F extends SettingsFeature>(feature: F, where: Record<string, unknown> = {}): Promise<SettingsOf<F>[]> {
    const rows = await this.#table(feature).findMany({ where });
    return rows.map((row) => this.#parse(feature, row));
  }

  update<F extends SettingsFeature>(guildId: string, feature: F, change: SettingsChange<F>): Promise<SettingsOf<F>> {
    return this.#updates.run(`${guildId}:${feature}`, async () => {
      const patch = typeof change === 'function' ? await change(await this.#load(guildId, feature)) : change;
      const data = Object.fromEntries(
        Object.entries(patch).filter(([key, value]) => key !== 'id' && value !== undefined),
      );
      if (!Object.keys(data).length) return this.get(guildId, feature);

      const row = await this.#table(feature).upsert({
        where: { id: guildId },
        create: { ...data, guildSettings: connectGuild(guildId) },
        update: data,
      });
      const settings = this.#parse(feature, row);
      await this.#cache.set(cacheKey(guildId, feature), { v: settings }, this.#ttl);
      return settings;
    });
  }

  async #load<F extends SettingsFeature>(guildId: string, feature: F): Promise<SettingsOf<F>> {
    const row = await this.#table(feature).findUnique({ where: { id: guildId } });
    return this.#parse(feature, row ?? { id: guildId });
  }

  #parse<F extends SettingsFeature>(feature: F, row: unknown): SettingsOf<F> {
    return this.#schemas[feature]!.parse(row) as SettingsOf<F>;
  }

  #table(feature: SettingsFeature) {
    return this.#tables[feature] as SettingsTable;
  }
}

const cacheKey = (guildId: string, feature: string) => CacheKeys.settings(guildId, feature, CACHE_VERSION);
