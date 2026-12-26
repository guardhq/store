import type { InputJsonValue, JobHandler, JobRow, JobTable, JsonValue } from './types';
import { KeyedQueue, withTimeout } from '../shared/utils/async';
import type { Logger } from '../shared/logger';
import { randomUUID } from 'node:crypto';


interface Definition {
  handler: JobHandler<never>;
  maxLateMs: number;
}

const BATCH_SIZE = 50;
const MOVE_BATCH_SIZE = 1_000;
const LEASE_MS = 10 * 60_000;

export class JobStore {
  private readonly definitions = new Map<string, Definition>();
  private readonly changes = new KeyedQueue<string>();
  private current: Promise<void> | null = null;
  private stopped = false;
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: JobTable,
    private readonly logger: Logger,
    private readonly shard = 0,
  ) {}

  define<P>(name: string, handler: JobHandler<P>, options: { maxLateMs: number }) {
    if (this.definitions.has(name)) throw new Error(`A job named "${name}" is already defined.`);
    this.definitions.set(name, { handler: handler as JobHandler<never>, maxLateMs: options.maxLateMs });
  }

  async schedule<P extends InputJsonValue>(
    name: string,
    guildId: string,
    runAt: Date,
    payload: P,
  ): Promise<string> {
    if (!this.definitions.has(name)) throw new Error(`No job named "${name}".`);
    const id = randomUUID();
    await this.prisma.scheduledJob.create({ data: { id, name, guildId, shard: this.shard, runAt, payload } });
    return id;
  }

  async ensure<P extends InputJsonValue>(name: string, guildId: string, runAt: Date, payload: P): Promise<boolean> {
    const definition = this.definitions.get(name);
    if (!definition) throw new Error(`No job named "${name}".`);
    return this.changes.run(`${guildId}:${name}`, async () => {
      await this.prisma.scheduledJob.deleteMany({
        where: { guildId, name, runAt: { lt: new Date(Date.now() - definition.maxLateMs) } },
      });
      const existing = await this.prisma.scheduledJob.count({
        where: { guildId, name, id: { notIn: [...this.running] } },
      });
      if (existing) return false;
      await this.schedule(name, guildId, runAt, payload);
      return true;
    });
  }

  replace<P extends InputJsonValue>(
    name: string,
    guildId: string,
    runAt: Date,
    payload: P | ((previous: JsonValue | null) => P),
  ): Promise<void> {
    return this.changes.run(`${guildId}:${name}`, async () => {
      const previous = await this.prisma.scheduledJob.findFirst({
        where: { guildId, name },
        orderBy: { runAt: 'asc' },
      });
      // The new job exists before the old ones go, so a failure in between never leaves none
      const id = await this.schedule(
        name,
        guildId,
        runAt,
        typeof payload === 'function' ? payload(previous?.payload ?? null) : payload,
      );
      await this.prisma.scheduledJob.deleteMany({ where: { guildId, name, id: { not: id } } });
    });
  }

  cancel(guildId: string, name: string): Promise<number> {
    return this.changes.run(`${guildId}:${name}`, async () => {
      const { count } = await this.prisma.scheduledJob.deleteMany({ where: { guildId, name } });
      return count;
    });
  }

  /** Gives every job to the shard that has its server now: the shard count may have changed since it was scheduled */
  async assignShards(shardOf: (guildId: string) => number) {
    const moves = new Map<number, string[]>();
    for (const { id, shard, guildId, payload } of await this.prisma.scheduledJob.findMany({})) {
      // Jobs about a ticket or a thread keep that id in `guildId`, and the server's in the payload
      const inPayload = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload.guildId : null;
      const target = shardOf(typeof inPayload === 'string' ? inPayload : guildId);
      if (target !== shard) moves.set(target, [...(moves.get(target) ?? []), id]);
    }
    for (const [shard, ids] of moves) {
      for (let i = 0; i < ids.length; i += MOVE_BATCH_SIZE)
        await this.prisma.scheduledJob.updateMany({
          where: { id: { in: ids.slice(i, i + MOVE_BATCH_SIZE) } },
          data: { shard },
        });
    }
  }

  poll(now = new Date()): Promise<void> {
    if (this.current || this.stopped) return this.current ?? Promise.resolve();
    this.current = (async () => {
      const due = await this.prisma.scheduledJob.findMany({
        where: { shard: this.shard, runAt: { lte: now } },
        orderBy: { runAt: 'asc' },
        take: BATCH_SIZE,
      });
      for (const job of due) {
        if (this.stopped) break;
        await this.claimAndRun(job, now);
      }
    })().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  async stop(timeoutMs: number) {
    this.stopped = true;
    if (!this.current) return;

    const settled = this.current.then(
      () => true,
      () => true,
    );
    if (!(await withTimeout(settled, timeoutMs, false)))
      this.logger.warn(`Stopped without waiting for a job that ran longer than ${timeoutMs}ms.`);
  }

  private async claimAndRun(row: JobRow, now: Date) {
    const job = { ...row }; // its own copy, so claiming can't change the run time it was due at
    // Claimed by moving its run time ahead, and deleted once it ran: a crash mid-run delays it instead of losing it
    const { count } = await this.prisma.scheduledJob.updateMany({
      where: { id: job.id, runAt: job.runAt },
      data: { runAt: new Date(Date.now() + LEASE_MS) },
    });
    if (!count) return;
    this.running.add(job.id);
    try {
      await this.run(job, now);
    } finally {
      this.running.delete(job.id);
      await this.prisma.scheduledJob
        .deleteMany({ where: { id: job.id } })
        .then(undefined, (error: unknown) =>
          this.logger.error(`Job "${job.name}" (${job.id}) ran but stays queued: deleting it failed.`, error),
        );
    }
  }

  private async run(job: JobRow, now: Date) {
    const definition = this.definitions.get(job.name);
    if (!definition) return this.logger.warn(`Dropped job "${job.name}" (${job.id}): no handler.`);

    const lateMs = now.valueOf() - job.runAt.valueOf();
    if (lateMs > definition.maxLateMs)
      return this.logger.debug(`Dropped job "${job.name}" (${job.id}): ${Math.round(lateMs / 1000)}s late.`);

    try {
      await definition.handler(job.payload as never, { id: job.id, guildId: job.guildId, runAt: job.runAt, lateMs });
    } catch (error) {
      this.logger.error(`Job "${job.name}" (${job.id}) failed.`, error);
    }
  }
}
