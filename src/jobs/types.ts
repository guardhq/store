export type JsonValue = string | number | boolean | JsonObject | JsonArray | null;
export type JsonObject = { [Key in string]?: JsonValue };
export type JsonArray = JsonValue[];
export type InputJsonValue = string | number | boolean | InputJsonObject | InputJsonArray | { toJSON(): unknown };
export type InputJsonObject = { readonly [Key in string]?: InputJsonValue | null };
export type InputJsonArray = ReadonlyArray<InputJsonValue | null>;

export interface JobRow {
  id: string;
  name: string;
  guildId: string;
  shard: number;
  payload: JsonValue;
  runAt: Date;
}

export interface JobTable {
  scheduledJob: {
    create(args: {
      data: { id: string; name: string; guildId: string; shard: number; runAt: Date; payload: InputJsonValue };
    }): PromiseLike<unknown>;
    deleteMany(args: {
      where: { id?: string | { not: string }; guildId?: string; name?: string; runAt?: { lt: Date } };
    }): PromiseLike<{ count: number }>;
    updateMany(args: {
      where: { id: string | { in: string[] }; runAt?: Date };
      data: { runAt?: Date; shard?: number };
    }): PromiseLike<{ count: number }>;
    count(args: { where: { guildId: string; name: string; id: { notIn: string[] } } }): PromiseLike<number>;
    findFirst(args: {
      where: { guildId: string; name: string };
      orderBy: { runAt: 'asc' };
    }): PromiseLike<JobRow | null>;
    findMany(args: {
      where?: { shard: number; runAt: { lte: Date } };
      orderBy?: { runAt: 'asc' };
      take?: number;
    }): PromiseLike<JobRow[]>;
  };
}

export interface JobContext {
  id: string;
  guildId: string;
  runAt: Date;
  lateMs: number;
}

export type JobHandler<P> = (payload: P, job: JobContext) => unknown;

/** How often and how long a job retries while Discord or the server is down */
export const OUTAGE_RETRY = { delayMs: 5 * 60_000, max: 24 };
