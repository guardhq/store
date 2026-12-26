import { z } from 'zod';


export const csv = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

export const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === 'true'));

export const baseEnv = {
  NODE_ENV: z.enum(['development', 'staging', 'production']).default('development'),

  DISCORD_TOKEN: z.string().min(1),
  DEV_GUILD_IDS: csv,
  DEVELOPER_IDS: csv,

  SHARDING: z.union([z.literal('auto'), z.coerce.number().int().min(1)]).optional(),

  DATABASE_URL: z.url(),
  DATABASE_SCHEMA: z.string().optional(),

  REDIS_URL: z.url(),
  REDIS_PREFIX: z.string().default(''),
  REDIS_CLEAR: flag,

  EVAL_CODE: z.string().optional(),
  GUIDE_URL: z.url().optional(),
  PRESENCE_INTENT: flag,
  BRAND_COLOR: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i, 'BRAND_COLOR must be a hex color like #6973FF')
    .optional(),

  TRANSCRIPTS_URL: z.url().optional(),
  TRANSCRIPTS_TOKEN: z.string().optional(),

  CHALK_DEBUG: flag,
  CHALK_TIMESTAMPS: flag,
  CHALK_FILE: z.string().optional(),
  CHALK_WEBHOOK: z.url().optional(),
};

interface StageFlags {
  NODE_ENV: 'development' | 'staging' | 'production';
  REDIS_CLEAR?: boolean | undefined;
  CHALK_DEBUG?: boolean | undefined;
  CHALK_TIMESTAMPS?: boolean | undefined;
}

export function withStageDefaults<T extends StageFlags>(env: T) {
  return {
    ...env,
    REDIS_CLEAR: env.REDIS_CLEAR ?? env.NODE_ENV === 'development',
    CHALK_DEBUG: env.CHALK_DEBUG ?? env.NODE_ENV !== 'production',
    CHALK_TIMESTAMPS: env.CHALK_TIMESTAMPS ?? env.NODE_ENV === 'production',
  };
}

export function parseEnv<S extends z.ZodType>(schema: S): z.output<S> {
  const values = Object.fromEntries(
    Object.entries(process.env).filter(([, value]) => value !== undefined && value.trim() !== ''),
  );
  const result = schema.safeParse(values);
  if (result.success) return result.data;

  console.error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  process.exit(1);
}

/** Reads the environment every bot shares. `name` names the health file, like `/tmp/golu-health` */
export function loadEnv(name: string) {
  return parseEnv(
    z
      .object({ ...baseEnv, HEALTH_FILE: z.string().default(`/tmp/${name}-health`) })
      .refine((env) => !env.TRANSCRIPTS_URL === !env.TRANSCRIPTS_TOKEN, {
        path: ['TRANSCRIPTS_TOKEN'],
        message: 'Set TRANSCRIPTS_URL and TRANSCRIPTS_TOKEN together: the site refuses calls without the token.',
      })
      .transform(withStageDefaults),
  );
}

export type BotEnv = ReturnType<typeof loadEnv>;
export type Stage = BotEnv['NODE_ENV'];
