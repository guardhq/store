import type { GuildMember, Message, PartialMessage } from 'discord.js';
import type { DiscordStore } from '@guardhq/framework';
import type { RedisStore } from '../redis/RedisStore';
import type { Logger } from '../shared/logger';
import { TtlStore } from '../ttl/TtlStore';
import { CacheKeys } from '../redis/keys';


interface Handled {
  handled: boolean;
  handledBy: string | null;
}

interface Stage<E> {
  owner: string;
  order: number;
  handler: (event: E) => unknown;
}

class Pipeline<E extends Handled> {
  private readonly stages: Stage<E>[] = [];

  constructor(
    private readonly logger: Logger,
    private readonly label: string,
  ) {}

  add(owner: string, order: number, handler: (event: E) => unknown) {
    this.stages.push({ owner, order, handler });
    this.stages.sort((a, b) => a.order - b.order);
  }

  get size() {
    return this.stages.length;
  }

  describe(): string[] {
    return this.stages.map((stage) => `${stage.order}:${stage.owner}`);
  }

  async run(event: E) {
    for (const stage of this.stages) {
      if (event.handled) return;
      try {
        await stage.handler(event);
      } catch (error) {
        this.logger.error(`[${stage.owner}] ${this.label} stage failed.`, error);
      }
    }
  }
}

export function markHandled(event: Handled, owner: string) {
  event.handled = true;
  event.handledBy = owner;
}

export type MessageEventKind = 'create' | 'update';

export interface MessageEvent extends Handled {
  kind: MessageEventKind;
  message: Message<true>;
  previous: Message | PartialMessage | null;
}

/** Passes each message to the modules in order, until one marks it handled */
export class MessagePipeline {
  private readonly pipeline: Pipeline<MessageEvent>;
  private subscribed = false;

  constructor(
    private readonly gateway: DiscordStore,
    logger: Logger,
  ) {
    this.pipeline = new Pipeline(logger, 'Message');
  }

  use(owner: string, order: number, kinds: readonly MessageEventKind[], handler: (event: MessageEvent) => unknown) {
    this.pipeline.add(owner, order, (event) => (kinds.includes(event.kind) ? handler(event) : undefined));
    this.subscribe();
  }

  describe() {
    return this.pipeline.describe();
  }

  run(event: MessageEvent) {
    return this.pipeline.run(event);
  }

  private subscribe() {
    if (this.subscribed) return;
    this.subscribed = true;

    this.gateway.subscribe('pipeline', 'messageCreate', (message) => {
      if (!message.inGuild()) return;
      return this.run({ kind: 'create', message, previous: null, handled: false, handledBy: null });
    });
    this.gateway.subscribe('pipeline', 'messageUpdate', async (previous, message) => {
      if (!message.inGuild()) return;
      const full = message.partial ? await message.fetch().catch(() => null) : message;
      if (!full?.inGuild()) return;
      return this.run({ kind: 'update', message: full, previous, handled: false, handledBy: null });
    });
  }
}

export interface JoinEvent extends Handled {
  member: GuildMember;
}

const SCREENING_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Passes each new member to the modules in order, once they are past membership screening */
export class MemberJoinPipeline {
  private readonly pipeline: Pipeline<JoinEvent>;
  private readonly pending = new TtlStore<string, true>(7 * 24 * 60 * 60_000, 50_000);
  private subscribed = false;

  constructor(
    private readonly gateway: DiscordStore,
    logger: Logger,
    private readonly cache?: Pick<RedisStore, 'set' | 'delete'>,
  ) {
    this.pipeline = new Pipeline(logger, 'Join');
  }

  use(owner: string, order: number, handler: (event: JoinEvent) => unknown) {
    this.pipeline.add(owner, order, handler);
    this.subscribe();
  }

  describe() {
    return this.pipeline.describe();
  }

  run(member: GuildMember) {
    return this.pipeline.run({ member, handled: false, handledBy: null });
  }

  private subscribe() {
    if (this.subscribed) return;
    this.subscribed = true;
    const key = (member: GuildMember) => `${member.guild.id}:${member.id}`;
    this.gateway.subscribe('pipeline', 'guildMemberAdd', async (member) => {
      if (!member.pending) return this.run(member);
      this.pending.set(key(member), true);
      await this.cache?.set(CacheKeys.screening(key(member)), 1, SCREENING_TTL_SECONDS);
    });
    this.gateway.subscribe('pipeline', 'guildMemberUpdate', async (oldMember, member) => {
      if (member.pending) return;
      let waited = this.pending.delete(key(member));
      if (waited) void this.cache?.delete(CacheKeys.screening(key(member)));
      else if (oldMember.partial && this.cache) waited = (await this.cache.delete(CacheKeys.screening(key(member)))) > 0;
      if (waited || (!oldMember.partial && oldMember.pending)) return this.run(member);
    });
  }
}
