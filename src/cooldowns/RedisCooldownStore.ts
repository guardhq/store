import { CooldownStore, MemoryCooldownStore } from '@guardhq/framework';
import type { RedisStore } from '../redis/RedisStore';


export class RedisCooldownStore implements CooldownStore {
  private readonly fallback = new MemoryCooldownStore();

  constructor(private readonly cache: RedisStore) {}

  async acquire(commandId: string, userId: string, duration: number, retried = false): Promise<number | null> {
    const key = `cooldown:${commandId}:${userId}`;
    const expiresAt = Date.now() + duration;

    const acquired = await this.cache.setIfAbsent(key, String(expiresAt), duration);
    if (acquired === null) return this.fallback.acquire(commandId, userId, duration);
    if (acquired) return null;

    const existing = Number(await this.cache.getRaw(key));
    if (Number.isFinite(existing) && existing > Date.now()) return existing;
    // The other cooldown ran out between the two calls: claim a fresh one instead of letting this through unset
    return retried ? null : this.acquire(commandId, userId, duration, true);
  }
}
