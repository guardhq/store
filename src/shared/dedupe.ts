import { Chalk, type ChalkLevel, type LogRecord, type Transport } from '@guardhq/chalk';


interface DedupeOptions {
  windowMs?: number;
  maxWindowMs?: number;
  maxKeys?: number;
  now?: () => number;
}

interface Repeat {
  record: LogRecord;
  count: number;
  since: number;
  until: number;
  windowMs: number;
}

const WARN = 40;
const FATAL = 60;
const SWEEP_MS = 5_000;

function formatSpan(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 6) / 10}h`;
}

export class DedupeTransport implements Transport {
  public readonly level?: ChalkLevel;
  private readonly repeats = new Map<string, Repeat>();
  private readonly summaries: Chalk;
  private readonly windowMs: number;
  private readonly maxWindowMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly inner: Transport,
    options: DedupeOptions = {},
  ) {
    this.level = inner.level;
    this.windowMs = options.windowMs ?? 60_000;
    this.maxWindowMs = options.maxWindowMs ?? 30 * 60_000;
    this.maxKeys = options.maxKeys ?? 500;
    this.now = options.now ?? Date.now;
    this.summaries = new Chalk({ level: 'trace', console: false, transports: [inner] });
  }

  write(record: LogRecord) {
    if (record.severity < WARN || record.severity >= FATAL) return this.inner.write(record);

    const now = this.now();
    const key = keyOf(record);
    let repeat = this.repeats.get(key);
    if (repeat && now >= repeat.until) repeat = this.settle(key, repeat, now);

    if (repeat) {
      repeat.count++;
      repeat.record = record;
      return;
    }
    if (this.repeats.size < this.maxKeys) {
      this.repeats.set(key, { record, count: 0, since: now, until: now + this.windowMs, windowMs: this.windowMs });
      this.timer ??= setInterval(() => this.sweep(), SWEEP_MS).unref();
    }
    this.inner.write(record);
  }

  sweep(now = this.now()) {
    for (const [key, repeat] of this.repeats) if (now >= repeat.until) this.settle(key, repeat, now);
    this.stopWhenIdle();
  }

  flushSync() {
    this.writePending();
    this.inner.flushSync?.();
  }

  async flush() {
    this.writePending();
    await this.inner.flush?.();
  }

  async close() {
    this.writePending();
    clearInterval(this.timer);
    this.timer = undefined;
    await this.inner.close?.();
  }

  private settle(key: string, repeat: Repeat, now: number): Repeat | undefined {
    if (repeat.count === 0) {
      this.repeats.delete(key);
      return undefined;
    }
    this.summarise(repeat, now);
    repeat.windowMs = Math.min(repeat.windowMs * 2, this.maxWindowMs);
    repeat.until = now + repeat.windowMs;
    return repeat;
  }

  private writePending() {
    const now = this.now();
    for (const repeat of this.repeats.values()) if (repeat.count > 0) this.summarise(repeat, now);
  }

  private summarise(repeat: Repeat, now: number) {
    const { record, count } = repeat;
    const logger = record.labels.length
      ? this.summaries.scope(Object.fromEntries(record.labels.map((label) => [label, true])))
      : this.summaries;
    const times = `${count} ${count === 1 ? 'time' : 'times'}`;
    const text = `${describe(record)} (repeated ${times} in ${formatSpan(now - repeat.since)})`;
    if (record.severity >= 50) logger.error(text);
    else logger.warn(text);
    repeat.count = 0;
    repeat.since = now;
  }

  private stopWhenIdle() {
    if (this.repeats.size || !this.timer) return;
    clearInterval(this.timer);
    this.timer = undefined;
  }
}

function keyOf(record: LogRecord) {
  const error = record.error ? `${record.error.name}: ${record.error.message}` : '';
  return `${record.severity}|${record.labels.join(',')}|${record.message}|${error}`;
}

function describe(record: LogRecord) {
  const { message, error } = record;
  if (!error || message.includes(error.message)) return message;
  const detail = `${error.name}: ${error.message.replace(/\s+/g, ' ').trim()}`;
  return `${message} ${detail.length > 300 ? `${detail.slice(0, 299)}…` : detail}`.trim();
}
