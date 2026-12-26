import { setTimeout as sleep } from 'node:timers/promises';
import { createTask, ScheduledTask } from 'node-cron';
import type { Logger } from '../shared/logger';


const SLOW_RUN_MS = 30_000;

export class CronStore {
  private readonly tasks = new Map<string, ScheduledTask>();
  private started = false;
  private readonly running = new Set<Promise<void>>();

  constructor(
    private readonly logger: Logger,
    private readonly timezone: string,
  ) {}

  add(name: string, expression: string, job: () => unknown) {
    if (this.tasks.has(name)) throw new Error(`A job named "${name}" is already scheduled.`);

    const task = createTask(expression, () => this.track(this.run(name, job)), {
      name,
      timezone: this.timezone,
      noOverlap: true,
      logger: {
        info: (message) => this.logger.debug(`[${name}] ${message}`),
        debug: (message) => this.logger.debug(`[${name}]`, message),
        warn: (message) => this.logger.warn(`[${name}] ${message}`),
        error: (message, error) => this.logger.error(`[${name}]`, message, error ?? ''),
      },
    });

    this.tasks.set(name, task);
    if (this.started) void task.start();
  }

  start() {
    if (this.started) return;
    this.started = true;
    for (const task of this.tasks.values()) void task.start();
    this.logger.debug(`Started ${this.tasks.size} job(s): ${[...this.tasks.keys()].join(', ')}`);
  }

  async stop(timeoutMs: number) {
    this.started = false;
    await Promise.all([...this.tasks.values()].map((task) => task.stop()));
    await Promise.race([Promise.all(this.running), sleep(timeoutMs, undefined, { ref: false })]);
  }

  private track(run: Promise<void>) {
    this.running.add(run);
    return run.finally(() => this.running.delete(run));
  }

  private async run(name: string, job: () => unknown) {
    const started = performance.now();
    try {
      await job();
    } catch (error) {
      this.logger.error(`Job "${name}" failed.`, error);
      return;
    }
    const duration = performance.now() - started;
    if (duration > SLOW_RUN_MS) this.logger.warn(`Job "${name}" took ${Math.round(duration / 1000)}s.`);
  }
}
