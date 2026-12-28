import { checkboxField, colorField, existingIds, modal, modalActions, radioField, readCheckboxes, readColor, readRadio, readRole, readRoles, readSelect, readSelectValues, readText, roleField, rolesField, selectField, textField, withNote } from '../../blocks';
import { capitalize, formatDuration, formatDurationInput, inlineCode, parseDuration, Seconds, splitList, truncate } from '../../../shared/utils';
import type { ChangeOptions, FieldDef, InputFieldDef, InputOptions, InputSpec, ListKey, NumberKey, PingOptions, TextKey } from '../types';
import { assertAssignableRole, assertCanPingRoles, assertCanSendPings, assertUsableEmoji } from '../../../shared/utils/guards';
import { activeInputs, change, Choice, choiceLabel, defineField, fieldLine, pageAfter, saveAndReact } from './shared';
import type { ModalContext, PanelContext, RenderContext } from '../../panel';
import { editButton, messageBlock } from '../../view';
import { UserError } from '../../../shared/errors';
import { mentionList } from '../../../shared/ui';
import type { Role } from 'discord.js';


const MAX_MODAL_PARTS = 5;

type ModalInput<T> = Pick<InputFieldDef<T>, 'input' | 'inputOptions'>;

/** Builds a modal from inputs, and reads them back in order. Each one is checked with the inputs before it already applied */
export function inputModal<T>(key: string, label: string, inputs: readonly ModalInput<T>[], note?: string) {
  if (inputs.length + (note ? 1 : 0) > MAX_MODAL_PARTS)
    throw new Error(`The field "${key}" has too many inputs for a modal.`);
  const active = (values: T, ctx: RenderContext) => activeInputs(inputs as InputFieldDef<T>[], values, ctx);
  return {
    build: (values: T, ctx: PanelContext) =>
      withNote(modal(label, ...active(values, ctx).map(({ input }) => input.component(values, ctx))), note),
    async read(current: T, ctx: ModalContext) {
      let patch: Partial<T> = {};
      for (const { input } of active(current, ctx))
        patch = { ...patch, ...(await input.read(ctx.interaction, { ...current, ...patch }, ctx)) };
      return patch;
    },
  };
}

export type ModalFieldOptions<T> = InputOptions<T> & { display: (values: T, ctx: RenderContext) => string };

/** A setting that opens a modal with one or more inputs */
export function modalField<T>(
  key: string,
  label: string,
  inputs: readonly ModalInput<T>[],
  options: ModalFieldOptions<T>,
  kind: 'e' | 'm' = 'm',
): FieldDef<T> {
  const form = inputModal(key, label, inputs, options.note);
  return defineField(key, label, options, (host) => {
    const edit = modalActions(`${host.prefix}.${kind}.${key}`, {
      build: async (ctx, arg) => form.build(await host.store.load(ctx, arg), ctx),
      submit: async (ctx, arg) => {
        await saveAndReact(host, ctx, options, (current) => form.read(current, ctx));
        await ctx.show(pageAfter(host, options), arg);
      },
    });
    return {
      routes: edit.routes,
      item: (values, ctx, arg, disabled) =>
        fieldLine(label, options, values, {
          value: options.display(values, ctx),
          lines: options.lines,
          button: editButton(edit.open, arg, { label: options.button, disabled }),
        }),
    };
  });
}

function inputField<T>(key: string, label: string, input: InputSpec<T>, options: InputOptions<T>): InputFieldDef<T> {
  return {
    ...modalField(key, label, [{ input }], { ...options, lines: undefined, display: input.display }, 'e'),
    input,
    inputOptions: options,
  };
}

export type NumberOptions<T> = InputOptions<T> &
  ChangeOptions<T, number | null> & {
    min: number;
    max: number;
    suffix?: string;
    fallback?: number | null;
    integer?: boolean;
    placeholder?: string;
  };

export function numberField<T>(key: NumberKey<T>, label: string, options: NumberOptions<T>): InputFieldDef<T> {
  const range = `between ${options.min} and ${options.max}`;
  const integer = options.integer ?? true;
  return inputField(
    key,
    label,
    {
      component: (values) =>
        textField(key, label, {
          value: values[key] === null ? '' : String(values[key]),
          placeholder: options.placeholder ?? options.fallback?.toString(),
          description: `A number ${range}.${options.fallback !== undefined ? ' Leave it empty for the default.' : ''}`,
          required: options.fallback === undefined,
          max: 12,
        }),
      read(interaction, current, ctx) {
        const input = readText(interaction, key);
        if (input === null) {
          if (options.fallback === undefined) throw new UserError(`**${label}** is required.`);
          return change(key, options.fallback, current, ctx, options);
        }
        const digits = input.replace(/[\s,%]/g, '');
        const value = /^-?\d+(\.\d+)?$/.test(digits) ? Number(digits) : NaN;
        if (!Number.isFinite(value) || (integer && !Number.isInteger(value)))
          throw new UserError(`**${label}** must be a ${integer ? 'whole ' : ''}number ${range}.`);
        if (value < options.min || value > options.max) throw new UserError(`**${label}** must be ${range}.`);
        return change(key, value, current, ctx, options);
      },
      display: (values) => (values[key] === null ? '*not set*' : `**${String(values[key])}${options.suffix ?? ''}**`),
    },
    options,
  );
}

const UNIT_SECONDS = { seconds: 1, minutes: Seconds.MINUTE, hours: Seconds.HOUR } as const;

export type DurationOptions<T> = InputOptions<T> &
  ChangeOptions<T, number | null> & {
    unit?: keyof typeof UNIT_SECONDS;
    min: number;
    max: number;
    fallback?: number | null;
    zeroLabel?: string;
    emptyLabel?: string;
    mode?: 'default' | 'weeks';
  };

export function durationField<T>(key: NumberKey<T>, label: string, options: DurationOptions<T>): InputFieldDef<T> {
  const { fallback, zeroLabel, emptyLabel } = options;
  const factor = UNIT_SECONDS[options.unit ?? 'seconds'];
  const format = (seconds: number) => formatDuration(seconds, { mode: options.mode ?? 'default' });
  const range = `between ${format(options.min)} and ${format(options.max)}`;
  const outOfRange = () => new UserError(`**${label}** must be ${range}.`);

  const placeholder = () => {
    if (fallback === undefined) return '10m';
    if (fallback) return formatDurationInput(fallback * factor);
    return ((fallback === 0 ? zeroLabel : emptyLabel) ?? zeroLabel ?? 'none').replace(/\*/g, '');
  };

  return inputField(
    key,
    label,
    {
      component: (values) => {
        const value = values[key] as number | null;
        return textField(key, `${label} (e.g. 1d 2h 30m)`, {
          value: value ? formatDurationInput(value * factor) : value === 0 && zeroLabel ? '0' : '',
          placeholder: placeholder(),
          description: `${capitalize(range)}.${fallback !== undefined ? ' Leave it empty for the default.' : ''}`,
          required: fallback === undefined,
          max: 30,
        });
      },
      read(interaction, current, ctx) {
        const input = readText(interaction, key);
        if (input === null) {
          if (fallback === undefined) throw new UserError(`**${label}** is required.`);
          return change(key, fallback, current, ctx, options);
        }
        const seconds = parseDuration(input);
        if (seconds === null) throw new UserError(`**${label}** should look like \`1d 2h\` or \`30m\`.`);
        const value = Math.floor(seconds / factor);
        if (seconds === 0 ? !zeroLabel : seconds < options.min || seconds > options.max || value === 0) throw outOfRange();
        return change(key, value, current, ctx, options);
      },
      display: (values) => {
        const value = values[key] as number | null;
        if (value) return `**${format(value * factor)}**`;
        return `*${(value === null ? emptyLabel : undefined) ?? zeroLabel ?? 'not set'}*`;
      },
    },
    options,
  );
}

export type TextOptions<T> = InputOptions<T> &
  PingOptions &
  ChangeOptions<T, string | null> & {
    max: number;
    min?: number;
    paragraph?: boolean;
    placeholder?: string;
    description?: string;
    fallback?: string | null;
    emptyLabel?: string;
    format?: (value: string) => string;
  };

export function textInputField<T>(key: TextKey<T>, label: string, options: TextOptions<T>): InputFieldDef<T> {
  return inputField(
    key,
    label,
    {
      component: (values) =>
        textField(key, label, {
          value: (values[key] as string | null) ?? '',
          placeholder: options.placeholder ?? options.fallback ?? undefined,
          description: options.description,
          paragraph: options.paragraph,
          min: options.min,
          max: options.max,
          required: !!options.min,
        }),
      read(interaction, current, ctx) {
        const value = readText(interaction, key) ?? options.fallback ?? null;
        if (options.min && (value?.length ?? 0) < options.min)
          throw new UserError(`**${label}** needs at least ${options.min} characters.`);
        if (value !== null && value.length > options.max)
          throw new UserError(`**${label}** can be up to ${options.max} characters.`);
        if (options.pingable) assertCanSendPings(ctx.member, value, label);
        return change(key, value, current, ctx, options);
      },
      display: (values) => {
        const value = values[key] as string | null;
        if (!value) return options.emptyLabel ?? '*not set*';
        if (options.format) return options.format(value);
        return options.paragraph ? messageBlock(value) : inlineCode(truncate(value, 200), true);
      },
    },
    options,
  );
}

export type EmojiOptions<T> = Omit<TextOptions<T>, 'max' | 'min' | 'paragraph' | 'format' | 'pingable'>;

export function emojiInputField<T>(key: TextKey<T>, label: string, options: EmojiOptions<T>): InputFieldDef<T> {
  return textInputField(key, label, {
    placeholder: '🎉',
    ...options,
    max: 100,
    format: (value) => value,
    validate: async (value, ctx, current) => {
      if (value !== current[key]) assertUsableEmoji(ctx.client, value);
      await options.validate?.(value, ctx, current);
    },
  });
}

export type ColorOptions<T> = InputOptions<T> &
  ChangeOptions<T, string | null> & { fallback?: string | null; description?: string };

export function colorInputField<T>(key: TextKey<T>, label: string, options: ColorOptions<T>): InputFieldDef<T> {
  const fallback = options.fallback ? ` (${options.fallback})` : '';
  return inputField(
    key,
    label,
    {
      component: (values) =>
        colorField(key, label, {
          value: values[key] as string | null,
          description: options.description ?? `Leave it empty for the default${fallback}.`,
        }),
      read: (interaction, current, ctx) =>
        change(
          key,
          readColor(interaction, key, current[key] as string | null) ?? options.fallback ?? null,
          current,
          ctx,
          options,
        ),
      display: (values) => (values[key] ? `**${String(values[key])}**` : `*default${fallback}*`),
    },
    options,
  );
}

export type ListOptions<T> = InputOptions<T> &
  ChangeOptions<T, string[]> & {
    max: number;
    tooLong?: string;
    parse?: (input: string | null) => string[];
    join?: string;
    placeholder?: string;
    description?: string;
  };

export function listField<T>(key: ListKey<T>, label: string, options: ListOptions<T>): InputFieldDef<T> {
  const join = options.join ?? ', ';
  return inputField(
    key,
    label,
    {
      component: (values) => {
        const value = (values[key] as string[]).join(join);
        if (value.length > 4000)
          throw new UserError(
            `**${label}** is too long to edit here. ${options.tooLong ?? 'Remove a few items first.'}`,
          );
        return textField(key, label, {
          value,
          placeholder: options.placeholder,
          description: options.description ?? `Split them with commas, up to ${options.max}.`,
          paragraph: true,
          max: 4000,
        });
      },
      read(interaction, current, ctx) {
        const items = (options.parse ?? ((input) => splitList(input)))(readText(interaction, key));
        if (items.length > options.max) throw new UserError(`**${label}** can have up to ${options.max} items.`);
        return change(key, items, current, ctx, options);
      },
      display: (values) => {
        const items = values[key] as string[];
        return items.length ? `**${items.length}** · ${inlineCode(truncate(items.join(join), 150))}` : '*none*';
      },
    },
    options,
  );
}

const MAX_CHOICES = 25;
const MAX_RADIO_CHOICES = 10;

function choiceOptions(choices: readonly Choice<unknown>[], picked: (value: string) => boolean) {
  return choices.map((choice) => ({
    label: truncate(choice.label, 100),
    value: String(choice.value),
    description: choice.description && truncate(choice.description, 100),
    default: picked(String(choice.value)),
  }));
}

function checkChoices(label: string, choices: readonly unknown[]) {
  if (choices.length > MAX_CHOICES) throw new Error(`${label}: a select menu holds at most ${MAX_CHOICES} choices.`);
}

export type ChoiceOptions<T, V> = InputOptions<T> &
  ChangeOptions<T, V> & {
    description?: string;
    select?: boolean;
  };

export function choiceField<T, K extends keyof T & string>(
  key: K,
  label: string,
  choices: readonly Choice<T[K]>[],
  options: ChoiceOptions<T, T[K]>,
): InputFieldDef<T> {
  checkChoices(label, choices);
  const find = (value: unknown) => choices.find((choice) => String(choice.value) === String(value));
  const radio = !options.select && choices.length >= 2 && choices.length <= MAX_RADIO_CHOICES;
  return inputField(
    key,
    label,
    {
      component: (values) =>
        (radio ? radioField : selectField)(key, label, choiceOptions(choices, (value) => value === String(values[key])), {
          description: options.description,
        }),
      read(interaction, current, ctx) {
        const choice = find((radio ? readRadio : readSelect)(interaction, key));
        if (!choice) throw new UserError(`Pick an option for **${label}**.`);
        return change(key, choice.value, current, ctx, options);
      },
      display: (values) => {
        const choice = find(values[key]);
        return choice ? choiceLabel(choice, `**${choice.label}**`) : '*not set*';
      },
    },
    options,
  );
}

export type ChecksOptions<T> = InputOptions<T> & ChangeOptions<T, string[]> & { description?: string; min?: number };

export function checksField<T>(
  key: ListKey<T>,
  label: string,
  choices: readonly Choice<string>[],
  options: ChecksOptions<T>,
): InputFieldDef<T> {
  checkChoices(label, choices);
  const { description, min = 0 } = options;
  const picked = (values: readonly string[]) => choices.filter((choice) => values.includes(choice.value));
  const menu = choices.length > MAX_RADIO_CHOICES;
  return inputField(
    key,
    label,
    {
      component: (values) => {
        const list = choiceOptions(choices, (value) => (values[key] as string[]).includes(value));
        return menu
          ? selectField(key, label, list, { description, min, max: choices.length, required: min > 0 })
          : checkboxField(key, label, list, { description, min });
      },
      read(interaction, current, ctx) {
        const values = picked(menu ? readSelectValues(interaction, key) : readCheckboxes(interaction, key));
        if (values.length < min) throw new UserError(`Pick at least ${min} for **${label}**.`);
        return change(key, values.map((choice) => choice.value), current, ctx, options);
      },
      display: (values) => {
        const selected = picked(values[key] as string[]);
        if (!selected.length) return '*none*';
        if (selected.length === choices.length) return '**All**';
        return truncate(selected.map((choice) => choiceLabel(choice)).join(' · '), 300);
      },
    },
    options,
  );
}

export type RoleListOptions<T> = InputOptions<T> &
  ChangeOptions<T, string[]> &
  PingOptions & { max: number; description?: string };

export function roleListInputField<T>(key: ListKey<T>, label: string, options: RoleListOptions<T>): InputFieldDef<T> {
  return inputField(
    key,
    label,
    {
      component: (values, ctx) =>
        rolesField(key, label, {
          values: existingIds(ctx, 'role', values[key] as string[]).slice(0, options.max),
          max: options.max,
          description: options.description,
        }),
      read(interaction, current, ctx) {
        const ids = readRoles(interaction, key).flatMap((role) => role?.id ?? []);
        if (ids.length > options.max) throw new UserError(`**${label}** holds up to ${options.max} roles.`);
        if (options.pingable) assertCanPingRoles(ctx.member, ids, current[key] as string[]);
        return change(key, ids, current, ctx, options);
      },
      display: (values) => {
        const ids = values[key] as string[];
        return ids.length ? mentionList(ids, 'role', 3) : '*no roles*';
      },
    },
    options,
  );
}

export type RoleOptions<T> = InputOptions<T> &
  ChangeOptions<T, string | null> &
  PingOptions & {
    description?: string;
    required?: boolean;
    assignable?: boolean;
  };

export function roleInputField<T>(key: TextKey<T>, label: string, options: RoleOptions<T>): InputFieldDef<T> {
  return inputField(
    key,
    label,
    {
      component: (values, ctx) =>
        roleField(key, label, {
          value: existingIds(ctx, 'role', values[key] ? [values[key] as string] : [])[0],
          description: options.description,
          required: options.required,
        }),
      read(interaction, current, ctx) {
        const role = readRole(interaction, key);
        if (!role && options.required) throw new UserError(`Pick a role for **${label}**.`);
        if (role && options.assignable) assertAssignableRole(ctx.member, role as Role);
        if (role && options.pingable) assertCanPingRoles(ctx.member, [role.id], [String(current[key])]);
        return change(key, role?.id ?? null, current, ctx, options);
      },
      display: (values) => (values[key] ? `<@&${String(values[key])}>` : '*no role*'),
    },
    options,
  );
}
