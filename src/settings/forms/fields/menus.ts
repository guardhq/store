import { type ButtonBuilder, ChannelType, MessageActionRowComponentBuilder, SectionBuilder, StringSelectMenuBuilder } from 'discord.js';
import { colorField, existingIds, ID_LIST_EMOJIS, idListBlock, idsMenu, modal, modalActions, readColor, toggleIds } from '../../blocks';
import type { ChangeOptions, FieldDef, FieldHost, FieldOptions, ListKey, PingOptions, TextKey } from '../types';
import { assertCanPingRoles, assertCanPostIn, capitalize, emojiObject, truncate } from '../../../shared/utils';
import { actionButton, itemRow, navButtons, openButton, text, view, ViewItem, withEmoji } from '../../view';
import { acknowledge, defineAction, definePage, Page, PanelContext, RenderContext } from '../../panel';
import { change, Choice, defineField, fieldLine, hintOf, saveAndReact, savePick } from './shared';
import { branch, mentionList } from '../../../shared/ui';
import { emojis, presetColors } from '../../theme';
import { UserError } from '../../../shared/errors';
import { brand } from '../../../shared/brand';


const MAX_CHOICES = 25;

export type IdKind = 'channel' | 'role' | 'user';

const lines = (...parts: (string | null | false | undefined)[]) => text(parts.filter(Boolean).join('\n'));

function channelIcon(types: readonly ChannelType[]) {
  const only = (...kinds: ChannelType[]) => types.length > 0 && types.every((type) => kinds.includes(type));
  if (only(ChannelType.GuildVoice, ChannelType.GuildStageVoice)) return emojis.voice;
  if (only(ChannelType.GuildForum)) return emojis.forum;
  if (only(ChannelType.GuildCategory)) return emojis.folder;
  return emojis.channel;
}

/** A menu under its own heading, with an optional button beside the heading */
function menuItems(
  heading: { label: string; emoji?: string; hint: string | null; button?: ButtonBuilder | null },
  menu: MessageActionRowComponentBuilder,
): ViewItem[] {
  const content = lines(
    withEmoji(heading.emoji, `**${heading.label}**`),
    heading.hint && branch(truncate(heading.hint, 300).split('\n')),
  );
  return [
    heading.button
      ? new SectionBuilder().addTextDisplayComponents(content).setButtonAccessory(heading.button)
      : content,
    itemRow(menu),
  ];
}

const menuOption = (choice: Choice<unknown>, picked: boolean) => ({
  label: truncate(choice.label, 100),
  value: String(choice.value),
  description: choice.description && truncate(choice.description, 100),
  emoji: choice.emoji && emojiObject(choice.emoji),
  default: picked,
});

const pickAction = <T>(
  host: FieldHost<T>,
  route: string,
  options: FieldOptions<T>,
  apply: (picked: string[], current: T, ctx: PanelContext) => Partial<T> | Promise<Partial<T>>,
) => defineAction(route, (ctx) => savePick(host, ctx, options, (current) => apply(ctx.values, current, ctx)));

export type DropdownOptions<T, V> = FieldOptions<T> &
  ChangeOptions<T, V> & {
    placeholder?: string;
    bare?: boolean;
  };

export function dropdownField<T, K extends keyof T & string>(
  key: K,
  label: string,
  choicesOf: readonly Choice<T[K]>[] | ((values: T) => readonly Choice<T[K]>[]),
  options: DropdownOptions<T, T[K]>,
): FieldDef<T> {
  const list = (values: T) => (typeof choicesOf === 'function' ? choicesOf(values) : choicesOf);
  return defineField(key, label, options, (host) => {
    const action = pickAction(host, `${host.prefix}.d.${key}`, options, (picked, current, ctx) => {
      const choice = list(current).find((c) => String(c.value) === picked[0]);
      return !choice || choice.value === current[key] ? {} : change(key, choice.value, current, ctx, options);
    });
    return {
      routes: [action],
      size: options.bare ? 1 : 2,
      item: (values, _ctx, arg, disabled) => {
        const choices = list(values).slice(0, MAX_CHOICES);
        if (!choices.length) return null;
        const menu = new StringSelectMenuBuilder()
          .setCustomId(action.customId(arg))
          .setPlaceholder(options.placeholder ?? label)
          .setDisabled(disabled)
          .setOptions(choices.map((c) => menuOption(c, String(c.value) === String(values[key]))));
        return options.bare
          ? itemRow(menu)
          : menuItems({ label, emoji: options.emoji, hint: hintOf(options, values) }, menu);
      },
    };
  });
}

export type MultiDropdownOptions<T> = FieldOptions<T> & ChangeOptions<T, string[]> & { placeholder?: string };

export function multiDropdownField<T>(
  key: ListKey<T>,
  label: string,
  choices: readonly Choice<string>[],
  options: MultiDropdownOptions<T>,
): FieldDef<T> {
  if (choices.length > MAX_CHOICES)
    throw new Error(`The menu "${label}" can hold ${MAX_CHOICES} choices, not ${choices.length}.`);
  return defineField(key, label, options, (host) => {
    const action = pickAction(host, `${host.prefix}.d.${key}`, options, (picked, current, ctx) => {
      const values = choices.map((choice) => choice.value).filter((value) => picked.includes(value));
      return change(key, values, current, ctx, options);
    });
    return {
      routes: [action],
      size: 2,
      item: (values, _ctx, arg, disabled) =>
        menuItems(
          { label, emoji: options.emoji, hint: hintOf(options, values) },
          new StringSelectMenuBuilder()
            .setCustomId(action.customId(arg))
            .setPlaceholder(options.placeholder ?? label)
            .setMinValues(0)
            .setMaxValues(choices.length)
            .setDisabled(disabled)
            .setOptions(choices.map((c) => menuOption(c, (values[key] as string[]).includes(c.value)))),
        ),
    };
  });
}

/** The action and button that empty a list of channels, roles or users */
function clearList<T>(
  host: FieldHost<T>,
  route: string,
  kind: IdKind,
  key: ListKey<T>,
  options: FieldOptions<T> & ChangeOptions<T, string[]>,
) {
  const action = pickAction(host, `${route}.clear`, options, (_picked, current, ctx) =>
    change(key, [], current, ctx, options),
  );
  return {
    action,
    button: (arg: string, disabled: boolean) =>
      actionButton(action, `Clear ${capitalize(kind)}s`, { arg, emoji: emojis.broom, disabled }),
  };
}

export type IdsDropdownOptions<T> = DropdownOptions<T, string[]> & {
  max: number;
  types?: ChannelType[];
  button?: (values: T, ctx: RenderContext, arg: string) => ButtonBuilder | null;
};

export function idsDropdownField<T>(
  kind: IdKind,
  key: ListKey<T>,
  label: string,
  options: IdsDropdownOptions<T> & PingOptions,
): FieldDef<T> {
  if (options.max > MAX_CHOICES)
    throw new Error(`The menu "${label}" can hold ${MAX_CHOICES} ${kind}s, not ${options.max}.`);
  return defineField(key, label, options, (host) => {
    const route = `${host.prefix}.d.${key}`;
    const clear = clearList(host, route, kind, key, options);
    const action = pickAction(host, route, options, (picked, current, ctx) => {
      if (picked.length > options.max) throw new UserError(`You can pick up to ${options.max} ${kind}s.`);
      if (options.pingable) assertCanPingRoles(ctx.member, picked, current[key] as string[]);
      return change(key, picked, current, ctx, options);
    });
    return {
      routes: [action, clear.action],
      size: options.bare ? 1 : 2,
      item: (values, ctx, arg, disabled) => {
        const ids = values[key] as string[];
        const menu = idsMenu(kind, existingIds(ctx, kind, ids).slice(0, options.max), options.types)
          .setCustomId(action.customId(arg))
          .setPlaceholder(options.placeholder ?? label)
          .setMinValues(0)
          .setMaxValues(options.max)
          .setDisabled(disabled);
        if (options.bare) return itemRow(menu);
        return menuItems(
          {
            label,
            emoji: kind === 'channel' ? channelIcon(options.types ?? []) : (options.emoji ?? ID_LIST_EMOJIS[kind]),
            hint: hintOf(options, values),
            button: options.button
              ? options.button(values, ctx, arg)
              : clear.button(arg, !ids.length || disabled),
          },
          menu,
        );
      },
    };
  });
}

export type IdToggleOptions<T> = FieldOptions<T> &
  ChangeOptions<T, string[]> & { max: number; types?: ChannelType[]; placeholder?: string };

export function idToggleField<T>(
  kind: IdKind,
  key: ListKey<T>,
  label: string,
  options: IdToggleOptions<T>,
): FieldDef<T> {
  const noun = `${kind}s`;
  return defineField(key, label, options, (host) => {
    const route = `${host.prefix}.t.${key}`;
    const clear = clearList(host, route, kind, key, options);
    const action = pickAction(host, route, options, (picked, current, ctx) => {
      const ids = toggleIds(existingIds(ctx, kind, current[key] as string[]), picked);
      if (ids.length > options.max) throw new UserError(`**${label}** can have up to ${options.max} ${noun}.`);
      return change(key, ids, current, ctx, options);
    });
    return {
      routes: [action, clear.action],
      size: 2,
      item: (values, _ctx, arg, disabled) => {
        const ids = values[key] as string[];
        const hint = hintOf(options, values);
        return [
          lines(
            withEmoji(options.emoji ?? ID_LIST_EMOJIS[kind], `**${label}** · ${ids.length}`),
            mentionList(ids, kind, 15, `*no ${noun}*`),
            hint && `-# ${truncate(hint, 300)}`,
          ),
          itemRow(
            idsMenu(kind, [], options.types)
              .setCustomId(action.customId(arg))
              .setPlaceholder(options.placeholder ?? `Pick ${noun} to add or remove`)
              .setMinValues(1)
              .setMaxValues(MAX_CHOICES)
              .setDisabled(disabled),
          ),
        ];
      },
      rowButton: (values, _ctx, arg, disabled) =>
        (values[key] as string[]).length ? clear.button(arg, disabled) : null,
    };
  });
}

export type IdListOptions<T> = FieldOptions<T> & {
  max?: number;
  toggle?: boolean;
  button?: string;
  description?: string;
  validate?: (ids: string[], ctx: PanelContext) => void | Promise<void>;
};

export function idListField<T>(
  kind: IdKind,
  key: ListKey<T>,
  label: string,
  options: IdListOptions<T> & PingOptions & { types?: ChannelType[] },
): FieldDef<T> {
  return defineField(key, label, options, (host) => {
    const block = idListBlock(`${host.prefix}.l.${key}`, {
      kind,
      path: (arg) => [...host.path(arg), label],
      description: options.description ?? (typeof options.hint === 'string' ? options.hint : undefined),
      channelTypes: options.types,
      max: options.max,
      get: async (ctx, arg) => (await host.store.load(ctx, arg))[key] as string[],
      set: (ctx, _arg, ids) =>
        saveAndReact(host, ctx, options, (current) => {
          if (options.pingable) assertCanPingRoles(ctx.member, ids, current[key] as string[]);
          return { [key]: ids } as Partial<T>;
        }),
      validate: options.validate,
      toggle: options.toggle,
      back: host.page(),
    });
    return {
      routes: block.routes,
      item: (values, _ctx, arg, disabled) => {
        const ids = values[key] as string[];
        return fieldLine(label, options, values, {
          count: ids.length ? String(ids.length) : '*none*',
          value: ids.length ? mentionList(ids, kind, 3) : null,
          button: openButton(block.page, arg, {
            label: options.button ?? 'Edit',
            emoji: options.button ? undefined : ID_LIST_EMOJIS[kind],
            disabled,
          }),
        });
      },
    };
  });
}

export type ChannelOptions<T> = FieldOptions<T> &
  ChangeOptions<T, string | null> & { types: ChannelType[]; required?: boolean; placeholder?: string; postable?: boolean };

export function channelPickField<T>(key: TextKey<T>, label: string, options: ChannelOptions<T>): FieldDef<T> {
  return defineField(key, label, options, (host) => {
    const route = `${host.prefix}.c.${key}`;
    const set = defineAction(`${route}.set`, (ctx) => {
      const picked = ctx.values[0] ?? null;
      return savePick(
        host,
        ctx,
        options,
        async (current) => {
          if (!picked && options.required) throw new UserError(`Pick a channel for **${label}**.`);
          if (picked === current[key]) return {};
          if (options.postable) assertCanPostIn(ctx.member, picked);
          const toggled = picked && !current[key] ? await host.links.enable.get(key)?.(current, ctx) : {};
          return { ...(await change(key, picked, current, ctx, options)), ...toggled };
        },
        page,
      );
    });

    const page: Page = definePage(route, async (ctx, arg) => {
      const values = await host.store.load(ctx, arg);
      const id = values[key] as string | null;
      const name = brand().name;
      const hint = hintOf(options, values) ?? `Pick a channel for ${name} to post in.`;
      return view({
        path: [...host.path(arg), label],
        emoji: options.emoji,
        description:
          `${capitalize(name)} needs to see it and send messages there.` +
          (options.required ? '' : ' Unselect it to clear it.'),
        items: [
          lines(withEmoji(channelIcon(options.types), `**${label}**`), branch(hint.split('\n'))),
          itemRow(
            idsMenu('channel', existingIds(ctx, 'channel', id ? [id] : []), options.types)
              .setCustomId(set.customId(arg))
              .setPlaceholder(options.placeholder ?? 'Pick a channel')
              .setMinValues(options.required ? 1 : 0)
              .setMaxValues(1),
          ),
        ],
        nav: navButtons({ page: host.page(), arg }),
      });
    });

    host.links.channelPages.set(key, page);
    return {
      routes: [page, set],
      followsHeader: () => host.links.enable.has(key),
      item: (values, _ctx, arg, disabled) =>
        fieldLine(label, options, values, {
          value: values[key] ? `<#${String(values[key])}>` : '*no channel*',
          button: openButton(page, arg, { label: 'Edit', emoji: emojis.channel, disabled }),
        }),
    };
  });
}

const CUSTOM_COLOR = 'custom';

export function colorSelectField<T>(
  key: TextKey<T>,
  label: string,
  options: FieldOptions<T> & ChangeOptions<T, string | null>,
): FieldDef<T> {
  return defineField(key, label, options, (host) => {
    const route = `${host.prefix}.cs.${key}`;
    const save = (ctx: PanelContext, color: (current: T) => string | null) =>
      savePick(host, ctx, options, (current) => {
        const value = color(current);
        return value === current[key] ? {} : change(key, value, current, ctx, options);
      });
    const custom = modalActions(`${route}.m`, {
      build: async (ctx, arg) => {
        const value = (await host.store.load(ctx, arg))[key] as string | null;
        return modal(label, colorField(key, 'Color', { value: value ?? brand().embedColor }));
      },
      submit: (ctx) => save(ctx, (current) => readColor(ctx.interaction, key, current[key] as string | null)),
    });
    const pick = defineAction(
      route,
      async (ctx) => {
        if (ctx.values[0] === CUSTOM_COLOR) return custom.open.run(ctx);
        await acknowledge(ctx.interaction);
        await save(ctx, () => ctx.values[0] ?? null);
      },
      { defer: false },
    );
    return {
      routes: [pick, ...custom.routes],
      item: (values, _ctx, arg, disabled) => {
        const { embedColor } = brand();
        const current = ((values[key] as string | null) ?? embedColor).toUpperCase();
        const presets = presetColors(embedColor);
        const preset = presets.find((color) => color.value.toUpperCase() === current);
        return itemRow(
          new StringSelectMenuBuilder()
            .setCustomId(pick.customId(arg))
            .setPlaceholder(label)
            .setDisabled(disabled)
            .setOptions(
              ...presets.map((color) => ({
                label: color.label,
                value: color.value,
                description: color.value,
                emoji: emojiObject(color.emoji),
                default: color === preset,
              })),
              {
                label: 'Custom Color',
                value: CUSTOM_COLOR,
                description: preset ? 'Pick any color' : `${current}, or pick another`,
                emoji: emojiObject(emojis.pencil),
                default: !preset,
              },
            ),
        );
      },
    };
  });
}
