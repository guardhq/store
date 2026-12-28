import type { JoinEvent, MemberJoinPipeline, MessageEvent, MessageEventKind, MessagePipeline } from './pipelines';
import { BotModule as FrameworkModule, type ModuleContext as FrameworkContext } from '@guardhq/framework';
import type { EventsOf, EventStore } from '../events/EventStore';
import type { ColorInput, Logger } from '../shared/logger';
import type { PrismaStore } from '../prisma/PrismaStore';
import type { TimerStore } from '../timers/TimerStore';
import type { RedisStore } from '../redis/RedisStore';
import type { CronStore } from '../cron/CronStore';
import type { JobStore } from '../jobs/JobStore';


export { DiscordStore, ModuleStore, type ManagedModule } from '@guardhq/framework';

/** What every module gets. Bots narrow `client`, `database` and `bus` to their own */
export interface ModuleContext extends FrameworkContext {
  logger: Logger;
  database: PrismaStore;
  cache: RedisStore;
  bus: EventStore<object>;
  scheduler: CronStore;
  timers: TimerStore;
  jobs: JobStore;
  pipeline: MessagePipeline;
  joins: MemberJoinPipeline;
}

/** The framework's module, with the bot's logger, database, cron jobs, events and pipelines */
export abstract class BotModule<Ctx extends ModuleContext = ModuleContext> extends FrameworkModule<Ctx> {
  protected readonly logger: Logger;

  constructor(ctx: Ctx, name: string, color: ColorInput = 'cyan') {
    super(ctx, name);
    this.logger = ctx.logger.scope(name, color);
  }

  protected get database(): Ctx['database'] {
    return this.ctx.database;
  }

  protected schedule(name: string, expression: string, job: () => unknown) {
    this.ctx.scheduler.add(`${this.name}.${name}`, expression, job);
  }

  protected subscribe<K extends keyof EventsOf<Ctx['bus']>>(
    event: K,
    handler: (payload: EventsOf<Ctx['bus']>[K]) => unknown,
  ) {
    (this.ctx.bus as unknown as EventStore<EventsOf<Ctx['bus']>>).on(event, this.name, handler);
  }

  protected onMessage(order: number, kinds: readonly MessageEventKind[], handler: (event: MessageEvent) => unknown) {
    this.ctx.pipeline.use(this.name, order, kinds, handler);
  }

  protected onJoin(order: number, handler: (event: JoinEvent) => unknown) {
    this.ctx.joins.use(this.name, order, handler);
  }
}
