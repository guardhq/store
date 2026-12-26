import type { BoundField, ChangeOptions, FieldDef, FieldHost, FieldOptions, InputFieldDef } from '../types';
import { isUserError, UserError } from '../../../shared/errors';
import type { PanelContext, RenderContext } from '../../panel';
import { formatPermissions } from '../../../shared/utils';
import type { ButtonBuilder } from 'discord.js';
import { isDeepStrictEqual } from 'node:util';
import { emojiGap } from '../../theme';
import { field } from '../../view';


export interface Choice<V> {
  label: string;
  value: V;
  description?: string;
  emoji?: string;
}

export type SaveValues<T> = (change: (current: T) => Partial<T> | Promise<Partial<T>>) => Promise<T>;

export const choiceLabel = (choice: Choice<unknown>, label = choice.label) =>
  choice.emoji ? `${choice.emoji}${emojiGap(choice.emoji)}${label}` : label;

export const hintOf = <T>(options: FieldOptions<T>, values: T) =>
  (typeof options.hint === 'function' ? options.hint(values) : options.hint) ?? null;

const isHidden = <T>(options: FieldOptions<T>, values: T, ctx: RenderContext) =>
  !!options.when && !options.when(values, ctx);

const isDisabled = <T>(options: FieldOptions<T>, values: T, ctx: RenderContext) =>
  (!!ctx.locked && !options.unlocked) || (options.disabled?.(values, ctx) ?? false);

export const isUsable = <T>(options: FieldOptions<T>, values: T, ctx: RenderContext) =>
  !isHidden(options, values, ctx) && !isDisabled(options, values, ctx);

export const activeInputs = <T>(inputs: readonly InputFieldDef<T>[], values: T, ctx: RenderContext) =>
  inputs.filter(({ inputOptions }) => !inputOptions || isUsable({ ...inputOptions, unlocked: true }, values, ctx));

type Draw<T, R> = (values: T, ctx: RenderContext, arg: string, disabled: boolean) => R;

interface FieldParts<T> extends Pick<BoundField<T>, 'routes' | 'size' | 'followsHeader'> {
  item: Draw<T, ReturnType<BoundField<T>['item']>>;
  header?: Draw<T, ButtonBuilder | null>;
  rowButton?: Draw<T, ButtonBuilder | null>;
}

/** Applies a field's `when` and `disabled` options, both when it's drawn and when someone uses it */
export function defineField<T>(
  key: string,
  label: string,
  options: FieldOptions<T>,
  bind: (host: FieldHost<T>) => FieldParts<T>,
): FieldDef<T> {
  const visible = <R>(draw: Draw<T, R>) => (values: T, ctx: RenderContext, arg: string) =>
    isHidden(options, values, ctx) ? null : draw(values, ctx, arg, isDisabled(options, values, ctx));
  return {
    key,
    label,
    bind(host) {
      const { item, header, rowButton, ...rest } = bind(host);
      return {
        ...rest,
        key,
        usable: (values, ctx) => isUsable(options, values, ctx),
        item: visible(item),
        header: header && visible(header),
        rowButton: rowButton && visible(rowButton),
      };
    },
  };
}

/** One line of a page: the setting's name, value and hint, with a button beside it */
export const fieldLine = <T>(
  label: string,
  options: FieldOptions<T>,
  values: T,
  parts: Pick<Parameters<typeof field>[0], 'value' | 'count' | 'emoji' | 'lines' | 'button'>,
) => field({ label, stacked: options.stacked, emoji: options.emoji, hint: hintOf(options, values), ...parts });

export const pageAfter = <T>(host: FieldHost<T>, options: FieldOptions<T>) =>
  options.leaveAfter && host.parent ? host.parent() : host.page();

export async function change<T, V>(
  key: string,
  value: V,
  current: T,
  ctx: PanelContext,
  options: ChangeOptions<T, V>,
): Promise<Partial<T>> {
  await options.validate?.(value, ctx, current);
  return { [key]: value, ...options.onChange?.(value, current) } as Partial<T>;
}

export async function saveAndReact<T>(
  host: FieldHost<T>,
  ctx: PanelContext,
  options: FieldOptions<T>,
  patch: Parameters<SaveValues<T>>[0],
): Promise<T> {
  let changed = false;
  const saved = await host.store.save(ctx, ctx.arg, async (current) => {
    const next = await patch(current);
    changed = Object.entries(next).some(([key, value]) => !isDeepStrictEqual(current[key as keyof T], value));
    return next;
  });
  if (changed) await options.afterChange?.(saved, ctx);
  return saved;
}

/** Saves a pick from a menu. When it's refused, `page` is drawn again, so the menu shows the saved value and not the pick */
export async function savePick<T>(
  host: FieldHost<T>,
  ctx: PanelContext,
  options: FieldOptions<T>,
  patch: Parameters<SaveValues<T>>[0],
  page = host.page(),
) {
  try {
    await saveAndReact(host, ctx, options, patch);
  } catch (error) {
    if (!isUserError(error)) throw error;
    await ctx.show(page, ctx.arg);
    return ctx.notice(error.message);
  }
  await ctx.show(pageAfter(host, options), ctx.arg);
}

export function requireBotPermissions(ctx: RenderContext, permissions: readonly bigint[], feature: string) {
  const me = ctx.guild.members.me;
  const missing = me ? me.permissions.missing(permissions) : [];
  if (missing.length) throw new UserError(`I need ${formatPermissions(missing)} for **${feature}**.`);
}
