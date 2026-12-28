import { DiscordStore, type ManagedModule, type ModuleContext, ModuleStore } from '../modules/BotModule';
import { FrameworkClient, type FrameworkHooks, shardHealthFile, shardOf } from '@guardhq/framework';
import { type ClientOptions, GatewayIntentBits, Partials, Status } from 'discord.js';
import { MemberJoinPipeline, MessagePipeline } from '../modules/pipelines';
import { RedisCooldownStore } from '../cooldowns/RedisCooldownStore';
import type { PrismaStore } from '../prisma/PrismaStore';
import { CLEARABLE_NAMESPACES } from '../redis/keys';
import { frameworkHooks } from '../shared/ui/hooks';
import type { BotEnv, Stage } from '../shared/env';
import type { BotConfig } from '../shared/config';
import { TimerStore } from '../timers/TimerStore';
import { EventStore } from '../events/EventStore';
import { RedisStore } from '../redis/RedisStore';
import { Heartbeat } from '../shared/heartbeat';
import { isUserError } from '../shared/errors';
import type { Logger } from '../shared/logger';
import { CronStore } from '../cron/CronStore';
import { JobStore } from '../jobs/JobStore';
import { rotateStatus } from './status';


const CHANNEL_EDIT_MAX_WAIT_MS = 10_000;

export interface BotClientOptions {
  /** The folder with the bot's `commands` and `components` */
  rootDir: string;
  env: BotEnv;
  config: BotConfig;
  logger: Logger;
  createDatabase(cache: RedisStore): PrismaStore;
  createModules(ctx: ModuleContext): Readonly<Record<string, ManagedModule>>;
  /** Replaces the shared discord.js options, e.g. `intents` */
  clientOptions?: Partial<ClientOptions>;
  /** Replaces the shared hooks (defaults to `frameworkHooks`) */
  hooks?: FrameworkHooks;
}

/** A client with the stores every bot uses. It connects them, starts the modules, and stops it all in order */
export class BotClient<Ready extends boolean = boolean> extends FrameworkClient<Ready> {
  public readonly logger: Logger;
  public readonly stage: Stage;
  public readonly cache: RedisStore;
  public readonly database: PrismaStore;
  public readonly bus: EventStore<object>;
  public readonly scheduler: CronStore;
  public readonly timers: TimerStore;
  public readonly jobs: JobStore;
  public readonly modules: Readonly<Record<string, ManagedModule>>;
  readonly #env: BotEnv;
  readonly #config: BotConfig;
  readonly #gateway: DiscordStore;
  readonly #heartbeat: Heartbeat;
  readonly #moduleStore: ModuleStore;
  #shutdown?: Promise<void>;

  constructor({ rootDir, env, config, logger, createDatabase, createModules, clientOptions, hooks = frameworkHooks }: BotClientOptions) {
    const cache = new RedisStore({
      url: env.REDIS_URL,
      prefix: env.REDIS_PREFIX,
      logger: logger.scope('redis', 'violet'),
      clearOnReconnect: CLEARABLE_NAMESPACES,
    });

    super({
      clientOptions: { ...defaultOptions(config), ...clientOptions },
      rootDir,
      prefix: config.prefix,
      developers: config.developerIds,
      registerCommands:
        config.isDevelopment && config.devGuildIds.length ? { guilds: [...config.devGuildIds] } : undefined,
      watch: config.isDevelopment,
      cooldownStore: new RedisCooldownStore(cache),
      hooks,
    });

    this.#env = env;
    this.#config = config;
    this.logger = logger.scope('client', 'orange');
    this.stage = config.stage;
    this.cache = cache;
    this.database = createDatabase(cache);
    this.bus = new EventStore(logger.scope('events', 'purple'));
    this.scheduler = new CronStore(logger.scope('cron', 'peach'), config.timezone);
    this.timers = new TimerStore(logger.scope('timers', 'peach'));
    this.jobs = new JobStore(this.database.prisma, logger.scope('jobs', 'peach'), this.shard?.ids[0] ?? 0);
    this.#gateway = new DiscordStore(this, logger.scope('gateway', 'orange'));

    this.modules = createModules({
      client: this,
      logger,
      database: this.database,
      cache,
      bus: this.bus,
      scheduler: this.scheduler,
      timers: this.timers,
      jobs: this.jobs,
      gateway: this.#gateway,
      pipeline: new MessagePipeline(this.#gateway, logger.scope('messages', 'orange')),
      joins: new MemberJoinPipeline(this.#gateway, logger.scope('joins', 'orange'), cache),
    });
    this.#moduleStore = new ModuleStore(this.logger);
    this.#moduleStore.register(...Object.values(this.modules));

    this.#heartbeat = new Heartbeat(
      shardHealthFile(env.HEALTH_FILE),
      {
        gateway: () => this.ws.shards.size > 0 && this.ws.shards.every((shard) => shard.status === Status.Ready),
        database: () => this.database.ping(),
      },
      logger.scope('health', 'green'),
    );
    this.scheduler.add('client.presence', '*/5 * * * *', () => this.#rotateStatus());
    this.scheduler.add('client.scheduled-jobs', '*/5 * * * * *', () => this.jobs.poll());
    this.scheduler.add('client.heartbeat', '*/30 * * * * *', () => this.#heartbeat.beat());

    this.#logFrameworkErrors();
    this.once('clientReady', () => void this.#onReady());
  }

  override async start(token: string) {
    await this.#heartbeat.clear();
    await this.database.connect();
    if (this.isPrimaryShard) await this.jobs.assignShards((guildId) => shardOf(guildId, this.shard?.count ?? 1));
    await this.cache.connect();
    if (this.#env.REDIS_CLEAR && this.isPrimaryShard && this.cache.ready) {
      const cleared = await this.cache.clearNamespaces(CLEARABLE_NAMESPACES);
      this.logger.debug(`Cleared ${cleared} cached key(s).`);
    }

    await this.#moduleStore.setup();
    await super.start(token);
  }

  /** Stops new work, waits for what's running, then closes every connection */
  shutdown(reason: string): Promise<void> {
    this.#shutdown ??= (async () => {
      const patience = this.#config.shutdownTimeoutMs / 2;
      this.logger.log(this.logger.bYellow('[SHUTDOWN]'), `Shutting down (${reason})…`);
      await this.#heartbeat.clear();
      this.#gateway.pause();
      await this.scheduler.stop(patience);
      await this.jobs.stop(patience);
      this.timers.stop();
      await this.#moduleStore.shutdown();
      await this.destroy();
      await this.cache.disconnect();
      await this.database.disconnect();
      this.logger.log(this.logger.bYellow('[SHUTDOWN]'), 'Shut down cleanly.');
    })();
    return this.#shutdown;
  }

  async #onReady() {
    if (!this.isReady()) return;
    this.logger.log(
      this.logger.bCyan('[READY]'),
      `Logged in as ${this.user.tag}: ${this.commands.size} commands, ${this.components.size} components.`,
    );
    try {
      void this.#rotateStatus();
      await this.application.emojis
        .fetch()
        .catch((error: unknown) => this.logger.debug("Couldn't fetch the application emojis.", error));
      await this.#moduleStore.ready();
    } finally {
      this.scheduler.start();
    }
  }

  async #rotateStatus() {
    if (this.isReady()) await rotateStatus(this, this.#config, this.logger);
  }

  #logFrameworkErrors() {
    const log = (kind: string, name: string, error: unknown) => {
      if (!isUserError(error)) this.logger.error(`${kind} "${name}" failed.`, error);
    };
    this.commandsModule.on('error', ({ command, error }) => log('Command', command.name, error));
    this.componentsModule.on('error', ({ component, error }) => log('Component', component.name, error));
    this.autocompletersModule.on('error', ({ autocompleter, command, error }) =>
      log('Autocompleter', autocompleter?.name ?? command.name, error),
    );
  }
}

function defaultOptions(config: BotConfig): ClientOptions {
  return {
    allowedMentions: { parse: ['users', 'roles'], repliedUser: false },
    rest: {
      rejectOnRateLimit: (limit) =>
        limit.route === '/channels/:id' && limit.method === 'PATCH' && limit.retryAfter > CHANNEL_EDIT_MAX_WAIT_MS,
    },
    partials: [Partials.User, Partials.Channel, Partials.GuildMember, Partials.Message, Partials.Reaction],
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildExpressions,
      ...(config.presenceIntent ? [GatewayIntentBits.GuildPresences] : []),
    ],
  };
}
