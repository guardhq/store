import { rm, writeFile } from 'node:fs/promises';
import { errorMessage } from './errors';
import type { Logger } from './logger';


interface HeartbeatChecks {
  gateway: () => boolean;
  database: () => Promise<unknown>;
}

const DATABASE_TIMEOUT_MS = 10_000;

export class Heartbeat {
  private failing: string | null = null;

  constructor(
    private readonly path: string,
    private readonly checks: HeartbeatChecks,
    private readonly logger: Logger,
    private readonly databaseTimeoutMs = DATABASE_TIMEOUT_MS,
  ) {}

  async beat(): Promise<boolean> {
    const problem = await this.check();
    if (problem) {
      if (this.failing !== problem) this.logger.warn(`Skipped the health heartbeat: ${problem}.`);
      this.failing = problem;
      return false;
    }

    try {
      await writeFile(this.path, `${Date.now()}\n`);
    } catch (error) {
      this.logger.warn(`Couldn't write the health file ${this.path}.`, error);
      return false;
    }
    if (this.failing) this.logger.log('Healthy again.');
    this.failing = null;
    return true;
  }

  async clear() {
    await rm(this.path, { force: true }).catch(() => undefined);
  }

  private async check(): Promise<string | null> {
    if (!this.checks.gateway()) return "the gateway isn't ready";
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.checks.database(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timed out')), this.databaseTimeoutMs);
        }),
      ]);
      return null;
    } catch (error) {
      return `the database check failed (${errorMessage(error).split('\n')[0]})`;
    } finally {
      clearTimeout(timer);
    }
  }
}
