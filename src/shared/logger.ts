import { Chalk, type ColorInput, FileTransport, type Transport, WebhookTransport } from '@guardhq/chalk';
import { DedupeTransport } from './dedupe';


export type Logger = Chalk;
export type { ColorInput };

export interface AppLoggerOptions {
  debug?: boolean;
  timestamps?: { locale: string; timeZone: string } | false;
  file?: string;
  webhook?: string;
  /** Shown on every line, to tell shards apart */
  shard?: number;
}

export function createAppLogger(options: AppLoggerOptions = {}): Logger {
  const format =
    options.timestamps &&
    new Intl.DateTimeFormat(options.timestamps.locale, {
      hour12: false,
      dateStyle: 'short',
      timeStyle: 'medium',
      timeZone: options.timestamps.timeZone,
    });
  const timestamps = format ? (date: Date) => format.format(date) : false;

  const transports: Transport[] = [];
  if (options.file) transports.push(new DedupeTransport(new FileTransport({ path: options.file, timestamps })));
  if (options.webhook) transports.push(new DedupeTransport(new WebhookTransport({ url: options.webhook })));

  return new Chalk({
    level: options.debug ? 'debug' : 'info',
    labels: options.shard === undefined ? {} : { [`shard ${options.shard}`]: 'grey' },
    timestamps,
    format: 'pretty',
    transports,
  });
}
