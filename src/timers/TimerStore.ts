import type { Logger } from '../shared/logger';


const MAX_DELAY = 2 ** 31 - 1;

export class TimerStore {
  private readonly pending = new Map<string, NodeJS.Timeout>();
  private sequence = 0;

  constructor(private readonly logger: Logger) {}

  after(ms: number, task: () => unknown, key?: string): () => void {
    const id = key ?? `#${++this.sequence}`;
    const cancelOnly = (timer: NodeJS.Timeout) => () => {
      if (this.pending.get(id) === timer) this.cancel(id);
    };
    const running = this.pending.get(id);
    if (running) return cancelOnly(running);

    // Node fires anything past MAX_DELAY after 1ms, so longer delays wait the most it allows
    const timer = setTimeout(() => {
      this.pending.delete(id);
      Promise.resolve()
        .then(task)
        .catch((error: unknown) => this.logger.error(`Delayed task "${id}" failed.`, error));
    }, Math.min(ms, MAX_DELAY));
    this.pending.set(id, timer.unref());
    return cancelOnly(timer);
  }

  cancel(key: string) {
    clearTimeout(this.pending.get(key));
    this.pending.delete(key);
  }

  stop() {
    for (const timer of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
  }
}
