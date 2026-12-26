import { type APISelectMenuOption, AttachmentBuilder, type ButtonBuilder, ButtonStyle, MessageFlags, StringSelectMenuBuilder } from 'discord.js';
import { change, defineField, fieldLine, isUsable, pageAfter, requireBotPermissions, saveAndReact, SaveValues } from './shared';
import type { BooleanKey, ChangeOptions, FieldDef, FieldHost, FieldOptions, TextKey } from '../types';
import { defineAction, Page, PanelContext, RenderContext, Route } from '../../panel';
import { actionButton, itemRow, openButton, switchButton } from '../../view';
import { fileField, modal, modalActions, readFileText } from '../../blocks';
import { UserError } from '../../../shared/errors';
import { truncate } from '../../../shared/utils';
import { onOff } from '../../../shared/ui';
import { emojis } from '../../theme';


export type ToggleOptions<T> = FieldOptions<T> &
  ChangeOptions<T, boolean> & {
    requires?: readonly bigint[];
    channel?: TextKey<T>;
  };

export function toggleField<T>(key: BooleanKey<T>, label: string, options: ToggleOptions<T>): FieldDef<T> {
  return defineField(key, label, options, (host) => {
    const turn = (value: boolean, current: T, ctx: PanelContext) => {
      if (current[key] === value) return {};
      if (value && options.requires?.length) requireBotPermissions(ctx, options.requires, label);
      return change(key, value, current, ctx, options);
    };
    // Picking the channel turns the setting on, and turning it on without a channel opens the channel page
    if (options.channel)
      host.links.enable.set(options.channel, (current, ctx) =>
        isUsable(options, current, { ...ctx, locked: false }) ? turn(true, current, ctx) : {},
      );
    const set = (value: boolean) =>
      defineAction(`${host.prefix}.${value ? 'on' : 'off'}.${key}`, async (ctx) => {
        const channelPage = value && options.channel && host.links.channelPages.get(options.channel);
        if (channelPage && !(await host.store.load(ctx, ctx.arg))[options.channel!])
          return ctx.show(channelPage, ctx.arg);
        await saveAndReact(host, ctx, options, (current) => turn(value, current, ctx));
        await ctx.show(pageAfter(host, options), ctx.arg);
      });
    const on = set(true);
    const off = set(false);
    const isHeader = options.placement === 'header';
    const button = (values: T, arg: string, disabled: boolean) => {
      const value = values[key] as boolean;
      return switchButton(value, value ? off : on, arg, disabled, isHeader);
    };

    const routes = [on, off];
    if (isHeader)
      return {
        routes,
        size: 0,
        header: (values, _ctx, arg, disabled) => button(values, arg, disabled),
        item: () => null,
      };
    return {
      routes,
      item: (values, _ctx, arg, disabled) =>
        fieldLine(label, options, values, {
          value: onOff(values[key] as boolean),
          button: button(values, arg, disabled),
        }),
    };
  });
}

/** Runs the bot's own code, then draws the page again unless that code already answered */
const customAction = <T>(
  host: FieldHost<T>,
  route: string,
  options: FieldOptions<T> & { modal?: boolean },
  run: (ctx: PanelContext, values: T, save: SaveValues<T>) => unknown,
) =>
  defineAction(
    route,
    async (ctx) => {
      const values = await host.store.load(ctx, ctx.arg);
      await run(ctx, values, (patch) => saveAndReact(host, ctx, options, patch));
      if (!options.modal && !ctx.answered) await ctx.show(host.page(), ctx.arg);
    },
    { defer: !options.modal },
  );

export type ButtonOptions<T> = FieldOptions<T> & {
  button?: string;
  icon?: string;
  style?: ButtonStyle;
  value?: (values: T, ctx: RenderContext) => string | null;
  modal?: boolean;
};

export function buttonField<T>(
  key: string,
  label: string,
  run: (ctx: PanelContext, values: T, save: SaveValues<T>) => unknown,
  options: ButtonOptions<T>,
): FieldDef<T> {
  return defineField(key, label, options, (host) => {
    const action = customAction(host, `${host.prefix}.b.${key}`, options, run);
    return {
      routes: [action],
      item: (values, ctx, arg, disabled) =>
        fieldLine(label, options, values, {
          value: options.value?.(values, ctx),
          button: actionButton(action, options.button ?? label, {
            arg,
            emoji: options.icon,
            style: options.style,
            disabled,
          }),
        }),
    };
  });
}

export interface SelectOptions<T> extends FieldOptions<T> {
  placeholder: string;
  choices: (values: T, ctx: RenderContext, arg: string) => APISelectMenuOption[] | Promise<APISelectMenuOption[]>;
  onSelect: (ctx: PanelContext, value: string, values: T, save: SaveValues<T>) => unknown;
  modal?: boolean;
}

export function selectMenuField<T>(key: string, options: SelectOptions<T>): FieldDef<T> {
  return defineField(key, options.placeholder, options, (host) => {
    const action = customAction(host, `${host.prefix}.s.${key}`, options, (ctx, values, save) =>
      ctx.values[0] === undefined ? undefined : options.onSelect(ctx, ctx.values[0], values, save),
    );
    return {
      routes: [action],
      item: async (values, ctx, arg, disabled) => {
        const choices = (await options.choices(values, ctx, arg)).slice(0, 25);
        if (!choices.length) return null;
        return itemRow(
          new StringSelectMenuBuilder()
            .setCustomId(action.customId(arg))
            .setPlaceholder(truncate(options.placeholder, 150))
            .setOptions(choices)
            .setDisabled(disabled),
        );
      },
    };
  });
}

export interface GroupOptions<T> extends FieldOptions<T> {
  locked?: (values: T) => boolean;
  description?: string | ((values: T, ctx: RenderContext, arg: string) => string | null);
  footer?: string | ((values: T, ctx: RenderContext, arg: string) => string | null);
  summary?: (values: T, ctx: RenderContext) => string | null;
  status?: (values: T) => boolean;
  nav?: (values: T, ctx: RenderContext, arg: string) => (ButtonBuilder | null | undefined | false)[];
}

export type GroupPageFactory = <T>(
  host: FieldHost<T>,
  key: string,
  label: string,
  fields: readonly FieldDef<T>[],
  options: GroupOptions<T>,
) => { page: Page; routes: Route[] };

export function groupField<T>(
  groupPage: GroupPageFactory,
  key: string,
  label: string,
  fields: readonly FieldDef<T>[],
  options: GroupOptions<T>,
): FieldDef<T> {
  return defineField(key, label, options, (host) => {
    const { page, routes } = groupPage(host, key, label, fields, options);
    return {
      routes,
      item: (values, ctx, arg, disabled) =>
        fieldLine(label, options, values, {
          count: options.status ? onOff(options.status(values)) : undefined,
          value: options.summary?.(values, ctx),
          button: openButton(page, arg, { disabled }),
        }),
    };
  });
}

export type LinkOptions<T> = FieldOptions<T> & {
  arg?: (arg: string) => string;
  value?: (values: T, ctx: RenderContext) => string | null | Promise<string | null>;
  count?: (values: T) => string;
  button?: string;
};

export function linkField<T>(
  key: string,
  label: string,
  target: (values: T) => Pick<Page, 'customId'>,
  options: LinkOptions<T>,
): FieldDef<T> {
  return defineField(key, label, options, () => ({
    routes: [],
    item: async (values, ctx, arg, disabled) =>
      fieldLine(label, options, values, {
        count: options.count?.(values),
        value: await options.value?.(values, ctx),
        button: openButton(target(values), options.arg?.(arg) ?? arg, { label: options.button, disabled }),
      }),
  }));
}

export type UploadOptions<T> = FieldOptions<T> & {
  maxBytes: number;
  description: string;
  parse: (text: string, current: T, ctx: PanelContext, bytes: Buffer) => Partial<T> | Promise<Partial<T>>;
  button?: string;
  value?: (values: T, ctx: RenderContext) => string | null;
};

export function uploadField<T>(key: string, label: string, options: UploadOptions<T>): FieldDef<T> {
  return defineField(key, label, options, (host) => {
    const upload = modalActions(`${host.prefix}.u.${key}`, {
      build: () => modal(label, fileField('file', 'File', { description: options.description })),
      submit: async (ctx, arg) => {
        const file = await readFileText(ctx.interaction, 'file', options.maxBytes);
        if (!file) throw new UserError('Pick a file to upload.');
        await saveAndReact(host, ctx, options, (current) => options.parse(file.text, current, ctx, file.bytes));
        await ctx.show(pageAfter(host, options), arg);
      },
    });
    return {
      routes: upload.routes,
      item: (values, ctx, arg, disabled) =>
        fieldLine(label, options, values, {
          emoji: options.emoji ?? emojis.add,
          value: options.value?.(values, ctx),
          button: actionButton(upload.open, options.button ?? 'Upload', { arg, emoji: emojis.add, disabled }),
        }),
    };
  });
}

export function downloadField<T>(
  key: string,
  label: string,
  file: (values: T, ctx: RenderContext) => { name: string; content: string },
  options: FieldOptions<T> & { button?: string },
): FieldDef<T> {
  return defineField(key, label, options, (host) => {
    const action = defineAction(`${host.prefix}.d.${key}`, async (ctx) => {
      const { name, content } = file(await host.store.load(ctx, ctx.arg), ctx);
      await ctx.interaction.followUp({
        files: [new AttachmentBuilder(Buffer.from(content, 'utf8'), { name })],
        flags: MessageFlags.Ephemeral,
      });
    });
    return {
      routes: [action],
      item: (values, _ctx, arg, disabled) =>
        fieldLine(label, options, values, {
          button: actionButton(action, options.button ?? 'Download', { arg, emoji: emojis.shop, disabled }),
        }),
    };
  });
}
