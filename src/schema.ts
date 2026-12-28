import { z } from 'zod';


export const bool = (fallback: boolean) => z.boolean().catch(fallback);
export const int = (fallback: number) => z.number().int().catch(fallback);
export const text = (fallback: string) => z.string().catch(fallback);
export const nullableText = () => z.string().nullable().catch(null);
export const nullableInt = () => z.number().int().nullable().catch(null);
export const idList = () => z.array(z.string()).catch([]);
export const textList = (fallback: string[] = []) => z.array(z.string()).catch(() => [...fallback]);
export const date = () => z.coerce.date().catch(() => new Date(0));
export const nullableDate = () => z.coerce.date().nullable().catch(null);

export const clampedInt = (fallback: number, min: number, max: number) =>
  z
    .number()
    .int()
    .transform((value) => Math.min(Math.max(value, min), max))
    .catch(fallback);

export const clampedNumber = (fallback: number, min: number, max: number) =>
  z
    .number()
    .finite()
    .transform((value) => Math.min(Math.max(value, min), max))
    .catch(fallback);

export const oneOf = <const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) =>
  z.enum(values).catch(fallback);

export function lenientArray<T extends z.ZodType>(item: T) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((value) => {
        const result = item.safeParse(value);
        return result.success ? [result.data as z.output<T>] : [];
      }),
    );
}

export function jsonObject<const T extends z.ZodRawShape>(shape: T) {
  const schema = z.object(shape);
  const defaults = schema.parse({});
  return z
    .preprocess((value) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}), schema)
    .catch(() => structuredClone(defaults));
}

export function jsonRecord<T extends z.ZodType>(value: T) {
  return z
    .record(z.string(), z.unknown())
    .catch({})
    .transform((record) =>
      Object.fromEntries(
        Object.entries(record).flatMap(([key, item]) => {
          const result = value.safeParse(item);
          return result.success ? [[key, result.data as z.output<T>]] : [];
        }),
      ),
    );
}

const hex = z
  .string()
  .regex(/^#?([0-9a-f]{6}|[0-9a-f]{8})$/i)
  .transform((value) => `#${value.replace('#', '').toUpperCase()}`);
export const hexColor = (fallback: string | null) => hex.nullable().catch(fallback);

export const embedSchema = jsonObject({
  title: z.string().optional().catch(undefined),
  description: z.string().optional().catch(undefined),
  color: hex.optional().catch(undefined),
  thumbnail: z.string().optional().catch(undefined),
  image: z.string().optional().catch(undefined),
  author: z
    .object({ name: z.string().optional().catch(undefined), iconUrl: z.string().optional().catch(undefined) })
    .optional()
    .catch(undefined),
  footer: z
    .object({ text: z.string().optional().catch(undefined), iconUrl: z.string().optional().catch(undefined) })
    .optional()
    .catch(undefined),
});

export type StoredEmbed = z.output<typeof embedSchema>;
