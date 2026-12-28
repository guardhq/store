import type { Logger } from '../shared/logger';


type Handler<T> = (payload: T) => unknown;
interface Subscription {
  owner: string;
  handler: Handler<never>;
}

export class EventStore<Events extends object = Record<string, unknown>> {
  private readonly subscriptions = new Map<keyof Events, Subscription[]>();

  constructor(private readonly logger: Logger) {}

  on<K extends keyof Events>(event: K, owner: string, handler: Handler<Events[K]>): () => void {
    const subscription: Subscription = { owner, handler: handler as Handler<never> };
    this.subscriptions.set(event, [...(this.subscriptions.get(event) ?? []), subscription]);
    return () =>
      this.subscriptions.set(
        event,
        (this.subscriptions.get(event) ?? []).filter((s) => s !== subscription),
      );
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    void this.emitAsync(event, payload);
  }

  async emitAsync<K extends keyof Events>(event: K, payload: Events[K]): Promise<void> {
    const subscriptions = this.subscriptions.get(event) ?? [];
    await Promise.all(
      subscriptions.map(async ({ owner, handler }) => {
        try {
          await (handler as Handler<Events[K]>)(payload);
        } catch (error) {
          this.logger.error(`[${owner}] Failed to handle "${String(event)}".`, error);
        }
      }),
    );
  }
}

export type EventsOf<B> = B extends EventStore<infer E> ? E : never;
