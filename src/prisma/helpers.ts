import { UserError } from '../shared/errors';


// Checked by name, as each bot generates its own copy of Prisma's error classes
const hasCode = (error: unknown, code: string) =>
  error instanceof Error && error.name === 'PrismaClientKnownRequestError' && Reflect.get(error, 'code') === code;

export const isUniqueViolation = (error: unknown) => hasCode(error, 'P2002');

export async function orMissing<T>(write: Promise<T>, what: string): Promise<T> {
  try {
    return await write;
  } catch (error) {
    if (hasCode(error, 'P2025')) throw new UserError(`That ${what} doesn't exist anymore.`);
    throw error;
  }
}

export function connectGuild(guildId: string) {
  return { connectOrCreate: { where: { id: guildId }, create: { id: guildId } } };
}

/** The Postgres schema to use: `DATABASE_SCHEMA`, or the one in the connection string */
export function databaseSchema(env: { DATABASE_URL: string; DATABASE_SCHEMA?: string }) {
  return env.DATABASE_SCHEMA ?? new URL(env.DATABASE_URL).searchParams.get('schema') ?? 'public';
}
