import { defineAction, definePage, guarded, ModalContext, Page, PageLink, PanelContext, RenderContext, Route } from './panel';
import { defineForm, FIELD_UNAVAILABLE, FieldBuilder, FieldDef, FormStore, sectionBack, SettingsSection } from './forms';
import { actionButton, divider, itemRow, listButtons, navButtons, text, view, ViewItem } from './view';
import { ButtonBuilder, ButtonStyle, LabelBuilder, StringSelectMenuBuilder } from 'discord.js';
import { assertDeleteConfirmed, confirmDelete, modal, modalActions, withNote } from './blocks';
import { emojiObject, KeyedQueue, truncate } from '../shared/utils';
import { isUserError, UserError } from '../shared/errors';
import { numberEmoji, rowNumber } from '../shared/ui';
import type { SettingsCategory } from './registry';
import { emojis } from './theme';


const creating = new KeyedQueue<string>();

export function childArg(parent: string, id: number | string) {
  return parent ? `${parent}.${id}` : String(id);
}

export function parseChildArg(arg: string): { parent: string; id: string } {
  const index = arg.lastIndexOf('.');
  return index === -1 ? { parent: '', id: arg } : { parent: arg.slice(0, index), id: arg.slice(index + 1) };
}

interface CollectionOptions<Item extends { id: number | string }> {
  id: string;
  title: string;
  path: (parent: string) => string[];
  emoji: string;
  description: string;
  noun: string;
  max: number;
  usable?: (ctx: RenderContext, parent: string) => boolean | Promise<boolean>;
  back: (parent: string) => { page: PageLink; arg?: string };
  list: (ctx: RenderContext, parent: string) => Promise<Item[]>;
  label: (item: Item, ctx: RenderContext) => string;
  mention?: (item: Item) => string;
  describe?: (item: Item, ctx: RenderContext) => string | null;
  itemEmoji?: (item: Item) => string;
  footer?: string;
  listItems?: (ctx: RenderContext, parent: string, items: Item[]) => (ViewItem | null)[];
  create: {
    title: string;
    inputs: (ctx: PanelContext, parent: string) => LabelBuilder[] | Promise<LabelBuilder[]>;
    note?: string;
    submit: (ctx: ModalContext, parent: string) => Promise<Item>;
  };
  item: {
    store: FormStore<Item>;
    fields: (f: FieldBuilder<Item>) => FieldDef<Item>[];
    description?: (item: Item, ctx: RenderContext) => string | null;
    footer?: (item: Item, ctx: RenderContext) => string | null;
    locked?: (item: Item) => boolean;
    nav?: (item: Item, ctx: RenderContext, arg: string) => (ButtonBuilder | null)[];
  };
  remove: (ctx: PanelContext, item: Item) => Promise<void>;
  quickEdit?: {
    inputs: (item: Item, ctx: PanelContext) => LabelBuilder[];
    submit: (ctx: ModalContext, item: Item) => Promise<void>;
  };
  routes?: () => Route[];
}

const LIST_PAGE_SIZE = 10;

const listArg = (parent: string, at?: number | string) =>
  at === undefined ? parent : `${parent}~${typeof at === 'number' ? at : `@${at}`}`;

function parseListArg(arg: string): { parent: string; page: number; id: string | null } {
  const index = arg.lastIndexOf('~');
  if (index === -1) return { parent: arg, page: 1, id: null };
  const at = arg.slice(index + 1);
  return {
    parent: arg.slice(0, index),
    page: at.startsWith('@') ? 1 : Math.max(1, Number.parseInt(at, 10) || 1),
    id: at.startsWith('@') ? at.slice(1) : null,
  };
}

export function defineCollection<Item extends { id: number | string }>(options: CollectionOptions<Item>) {
  const listRoute = options.id;
  // eslint-disable-next-line prefer-const
  let itemPage: Page;
  const Noun = options.noun.replace(/\b\w/g, (c) => c.toUpperCase());
  const nouns = options.noun.endsWith('y') ? `${options.noun.slice(0, -1)}ies` : `${options.noun}s`;

  const listPage: Page = definePage(listRoute, async (ctx, arg) => {
    const { parent, ...at } = parseListArg(arg);
    const items = await options.list(ctx, parent);
    const open = (await options.usable?.(ctx, parent)) ?? true;
    const pages = Math.max(1, Math.ceil(items.length / LIST_PAGE_SIZE));
    const index = at.id === null ? -1 : items.findIndex((item) => String(item.id) === at.id);
    const current = index === -1 ? Math.min(at.page, pages) : Math.floor(index / LIST_PAGE_SIZE) + 1;
    const offset = (current - 1) * LIST_PAGE_SIZE;
    const shown = items.slice(offset, offset + LIST_PAGE_SIZE);
    const add = actionButton(create.open, 'Add', {
      arg: parent,
      emoji: emojis.add,
      disabled: items.length >= options.max || !open,
    });
    const extra = options.listItems?.(ctx, parent, items) ?? [];

    const menu = () =>
      new StringSelectMenuBuilder().setCustomId(pick.customId(parent)).setPlaceholder(`Pick a ${options.noun} to edit`);

    if (!items.length)
      return view({
        path: options.path(parent),
        emoji: options.emoji,
        description: options.description,
        items: [
          text(`No ${nouns} yet. Add one to get started.`),
          divider(),
          itemRow(menu().setDisabled(true).setOptions({ label: `No ${nouns} yet`, value: 'none' })),
          listButtons(listPage, 1, 1, add, (at) => `${parent}~${at}`),
          ...(extra.length ? [divider(), ...extra] : []),
        ],
        footer: options.footer,
        nav: navButtons({ ...options.back(parent), close: true }),
      });

    const select = menu().setOptions(
      shown.map((item, i) => {
        const detail = options.describe?.(item, ctx);
        const emoji = numberEmoji(offset + i + 1) ?? options.itemEmoji?.(item);
        return {
          label: truncate(options.label(item, ctx), 100) || options.noun,
          value: String(item.id),
          ...(detail ? { description: truncate(detail, 50) } : {}),
          ...(emoji ? { emoji: emojiObject(emoji) } : {}),
        };
      }),
    );

    return view({
      path: options.path(parent),
      emoji: options.emoji,
      items: [
        text(
          [
            `**Page ${current}/${pages}** · **Items ${items.length}/${options.max}**`,
            ...shown.map((item, i) => {
              const detail = options.describe?.(item, ctx);
              const label = options.mention?.(item) ?? `**${truncate(options.label(item, ctx), 80)}**`;
              return `${rowNumber(offset + i + 1)}${label}${detail ? ` · ${truncate(detail, 80)}` : ''}`;
            }),
          ].join('\n'),
        ),
        divider(),
        itemRow(select),
        listButtons(listPage, current, pages, add, (at) => `${parent}~${at}`),
        ...(extra.length ? [divider(), ...extra] : []),
      ],
      footer: options.footer,
      nav: navButtons({ ...options.back(parent), close: true }),
    });
  });

  const quick = options.quickEdit;
  const quickSubmit = defineAction(`${listRoute}.qe`, async (ctx) => {
    if (!quick || !ctx.interaction.isModalSubmit()) return;
    const item = await options.item.store.load(ctx, ctx.arg);
    if (options.item.locked?.(item)) throw new UserError(FIELD_UNAVAILABLE);
    await quick.submit(ctx as ModalContext, item);
    const { parent, id } = parseChildArg(ctx.arg);
    await ctx.show(listPage, listArg(parent, id));
  });

  const pick = defineAction(
    `${listRoute}.pick`,
    async (ctx) => {
      const id = ctx.values[0];
      if (!id) return;
      const arg = childArg(ctx.arg, id);
      if (!quick) return ctx.show(itemPage, arg);
      const item = await options.item.store.load(ctx, arg);
      if (options.item.locked?.(item)) return ctx.show(itemPage, arg);
      const inputs = quick.inputs(item, ctx);
      if (inputs.length > 5) throw new Error(`The quick edit modal of "${listRoute}" has more than 5 components.`);
      const built = modal(`Edit ${options.label(item, ctx)}`, ...inputs);
      await ctx.showModal(built.setCustomId(quickSubmit.customId(arg)));
    },
    { defer: !quick },
  );

  const create = modalActions(`${listRoute}.new`, {
    build: async (ctx, parent) => {
      const items = await options.list(ctx, parent);
      if (items.length >= options.max) throw new UserError(`You can have up to ${options.max} ${nouns}.`);
      const inputs = await options.create.inputs(ctx, parent);
      if (inputs.length + (options.create.note ? 1 : 0) > 5)
        throw new Error(`The create modal of "${listRoute}" has more than 5 components.`);
      return withNote(modal(options.create.title, ...inputs), options.create.note);
    },
    // One create at a time per list, so two quick submits can't both pass the limit
    submit: (ctx, parent) => creating.run(`${ctx.guild.id}:${listRoute}:${parent}`, async () => {
      const items = await options.list(ctx, parent);
      if (items.length >= options.max) throw new UserError(`You can have up to ${options.max} ${nouns}.`);
      const item = await options.create.submit(ctx, parent);
      if (quick) await ctx.show(listPage, listArg(parent, item.id));
      else await ctx.show(itemPage, childArg(parent, item.id));
    }),
  });

  const remove = modalActions(`${listRoute}.del`, {
    build: () => confirmDelete(`Delete ${Noun}`, `Its settings are lost. You can't undo this.`),
    submit: async (ctx, arg) => {
      assertDeleteConfirmed(ctx.interaction);
      const { parent, id } = parseChildArg(arg);
      const index = (await options.list(ctx, parent)).findIndex((item) => String(item.id) === id);
      const item = await options.item.store.load(ctx, arg).catch((error: unknown) => {
        if (isUserError(error)) return null;
        throw error;
      });
      if (item && options.item.locked?.(item)) throw new UserError(`This ${options.noun} is locked, so it can't be deleted.`);
      if (item) await options.remove(ctx, item);
      await ctx.show(listPage, listArg(parent, Math.floor(Math.max(0, index) / LIST_PAGE_SIZE) + 1));
      if (item) await ctx.notice(`Deleted **${truncate(options.label(item, ctx), 80)}**.`, true);
    },
  });

  const form = defineForm<Item>({
    id: `${listRoute}.i`,
    store: options.item.store,
    path: (arg) => options.path(parseChildArg(arg).parent),
    crumbs: (item, arg, ctx) => [...options.path(parseChildArg(arg).parent), truncate(options.label(item, ctx), 40)],
    emoji: options.emoji,
    description: (item, ctx) => options.item.description?.(item, ctx) ?? null,
    footer: options.item.footer,
    back: (arg) => ({ page: listPage, arg: listArg(parseChildArg(arg).parent, parseChildArg(arg).id) }),
    fields: options.item.fields,
    locked: options.item.locked,
    nav: (item, ctx, arg) => [
      ...(options.item.nav?.(item, ctx, arg) ?? []),
      actionButton(remove.open, 'Delete', {
        arg,
        emoji: emojis.binRed,
        style: ButtonStyle.Danger,
        disabled: !!options.item.locked?.(item),
      }),
    ],
  });
  itemPage = form.page;

  const onlyWhenUsable = (route: Route, parentOf: (arg: string) => string): Route =>
    route.kind === 'page' || route.readOnly || !options.usable
      ? route
      : guarded(route, async (ctx) => {
          if (await options.usable!(ctx, parentOf(ctx.arg))) return true;
          await ctx.notice(FIELD_UNAVAILABLE);
          return false;
        });

  return {
    page: listPage,
    itemPage,
    routes: [
      listPage,
      onlyWhenUsable(pick, (arg) => parseListArg(arg).parent),
      ...(quick ? [onlyWhenUsable(quickSubmit, (arg) => parseChildArg(arg).parent)] : []),
      ...create.routes.map((route) => onlyWhenUsable(route, (arg) => arg)),
      ...[...remove.routes, ...form.routes].map((route) => onlyWhenUsable(route, (arg) => parseChildArg(arg).parent)),
      ...(options.routes?.() ?? []),
    ] as Route[],
  };
}

export function collectionSection<Item extends { id: number | string }>(
  options: Omit<CollectionOptions<Item>, 'back' | 'path'> & {
    category: SettingsCategory;
    order: number;
    summary?: (items: Item[]) => string;
  },
): SettingsSection {
  const collection = defineCollection<Item>({
    ...options,
    path: () => [options.title],
    back: () => ({ page: sectionBack(options.category) }),
  });
  return {
    id: options.id,
    title: options.title,
    emoji: options.emoji,
    category: options.category,
    description: options.description,
    order: options.order,
    page: collection.page,
    routes: collection.routes,
    summary: options.summary ? async (ctx) => options.summary!(await options.list(ctx, '')) : undefined,
  };
}
