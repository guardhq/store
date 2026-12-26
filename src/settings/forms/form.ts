import type { SettingsCategory, SettingsFeature, SettingsOf, SettingsPatch } from '../registry';
import { definePage, guarded, Page, PageLink, pageLink, RenderContext, Route } from '../panel';
import type { BoundField, ChannelLinks, FieldDef, FieldHost, FormStore } from './types';
import { HOME_ROUTE, itemRow, MAX_PAGE_ITEMS, navButtons, view } from '../view';
import { fieldBuilder, FieldBuilder, GroupPageFactory } from './fields';
import { isDirectCategory, spaced } from '../theme';
import type { ButtonBuilder } from 'discord.js';
import { UserError } from '../../shared/errors';


export const FIELD_UNAVAILABLE = "That setting can't be changed right now.";

type Resolvable<T, R> = R | ((values: T, ctx: RenderContext, arg: string) => R);

const resolve = <T, R>(
  value: Resolvable<T, R> | undefined,
  values: T,
  ctx: RenderContext,
  arg: string,
): R | undefined =>
  typeof value === 'function' ? (value as (values: T, ctx: RenderContext, arg: string) => R)(values, ctx, arg) : value;

interface PageOptions<T> {
  route: string;
  prefix: string;
  store: FormStore<T>;
  links?: ChannelLinks<T>;
  fields: readonly FieldDef<T>[];
  path: (arg: string) => string[];
  emoji?: string;
  description?: Resolvable<T, string | null>;
  footer?: Resolvable<T, string | null>;
  crumbs?: (values: T, arg: string, ctx: RenderContext) => string[] | Promise<string[]>;
  back: (arg: string) => { page: PageLink; arg?: string } | null;
  parent?: () => Page;
  nav?: (values: T, ctx: RenderContext, arg: string) => (ButtonBuilder | null | undefined | false)[];
  locked?: (values: T) => boolean;
  headerLocked?: (values: T) => boolean;
}

function formPage<T>(options: PageOptions<T>): { page: Page; routes: Route[] } {
  let bound: BoundField<T>[] = [];

  const page = definePage(options.route, async (ctx, arg) => {
    const values = await options.store.load(ctx, arg);
    const fieldCtx = { ...ctx, locked: options.locked?.(values) ?? false };
    const items = (await Promise.all(bound.map((field) => field.item(values, fieldCtx, arg)))).flat();
    const rowButtons = bound.map((field) => field.rowButton?.(values, fieldCtx, arg)).filter((button) => !!button);
    const headerCtx = { ...ctx, locked: options.headerLocked?.(values) ?? false };
    const headers = await Promise.all(bound.map((field) => field.header?.(values, headerCtx, arg)));
    return view({
      path: (await options.crumbs?.(values, arg, ctx)) ?? options.path(arg),
      emoji: options.emoji,
      description: resolve(options.description, values, ctx, arg),
      button: headers.find(Boolean),
      items: rowButtons.length ? [...items, itemRow(...rowButtons)] : items,
      footer: resolve(options.footer, values, ctx, arg),
      nav: navButtons(options.back(arg), ...(options.nav?.(values, fieldCtx, arg) ?? [])),
    });
  });

  const host: FieldHost<T> = {
    prefix: options.prefix,
    store: options.store,
    links: options.links ?? { channelPages: new Map(), enable: new Map() },
    emoji: options.emoji,
    page: () => page,
    parent: options.parent,
    path: options.path,
    locked: options.locked,
  };
  bound = options.fields.map((field) => field.bind(host));
  if (bound.filter((field) => field.header).length > 1)
    throw new Error(`The form "${options.prefix}" has more than one header field; a page shows only one.`);

  const guard = (field: BoundField<T>, route: Route): Route => {
    if (route.kind === 'page' || route.readOnly || !field.usable) return route;
    return guarded(route, async (ctx) => {
      const values = await options.store.load(ctx, ctx.arg);
      const locked = (field.header || field.followsHeader?.() ? options.headerLocked : options.locked)?.(values) ?? false;
      if (field.usable!(values, { ...ctx, locked })) return true;
      await ctx.show(page, ctx.arg);
      await ctx.notice(FIELD_UNAVAILABLE);
      return false;
    });
  };

  const max = MAX_PAGE_ITEMS - (options.footer ? 1 : 0);
  const size =
    bound.reduce((total, field) => total + (field.size ?? 1), 0) + (bound.some((field) => field.rowButton) ? 1 : 0);
  if (size > max)
    throw new Error(
      `The settings page "${options.route}" needs ${size} slots, but a page holds at most ${max}. ` +
        'Move some into a group.',
    );
  return { page, routes: [page, ...bound.flatMap((field) => field.routes.map((route) => guard(field, route)))] };
}

const groupPage: GroupPageFactory = (host, key, label, fields, options) =>
  formPage({
    route: `${host.prefix}.g.${key}`,
    prefix: host.prefix,
    store: host.store,
    links: host.links,
    fields,
    path: (arg) => [...host.path(arg), label],
    emoji: options.emoji,
    description: options.description,
    footer: options.footer,
    back: (arg) => ({ page: host.page(), arg }),
    parent: host.page,
    nav: options.nav,
    locked: (values) => (!options.unlocked && !!host.locked?.(values)) || !!options.locked?.(values),
    headerLocked: (values) => !options.unlocked && !!host.locked?.(values),
  });

export const createFields = <T>() => fieldBuilder<T>(groupPage);

interface FormOptions<T> {
  id: string;
  store: FormStore<T>;
  path: (arg: string) => string[];
  emoji?: string;
  description?: Resolvable<T, string | null>;
  footer?: Resolvable<T, string | null>;
  crumbs?: (values: T, arg: string, ctx: RenderContext) => string[] | Promise<string[]>;
  back: (arg: string) => { page: PageLink; arg?: string } | null;
  fields: (f: FieldBuilder<T>) => FieldDef<T>[];
  nav?: (values: T, ctx: RenderContext, arg: string) => (ButtonBuilder | null | undefined | false)[];
  locked?: (values: T) => boolean;
}

export function defineForm<T>(options: FormOptions<T>): { page: Page; routes: Route[] } {
  return formPage({
    route: options.id,
    prefix: options.id,
    store: options.store,
    fields: options.fields(createFields<T>()),
    path: options.path,
    emoji: options.emoji,
    description: options.description,
    footer: options.footer,
    crumbs: options.crumbs,
    back: options.back,
    nav: options.nav,
    locked: options.locked,
  });
}

export interface SettingsSection {
  readonly id: string;
  readonly title: string;
  readonly emoji: string;
  readonly category: SettingsCategory;
  readonly description: string;
  readonly order: number;
  readonly page: Page;
  readonly routes: readonly Route[];
  summary?(ctx: RenderContext): Promise<string | null>;
  status?(ctx: RenderContext): Promise<boolean | null>;
}

export const categoryRoute = (category: SettingsCategory) => `${HOME_ROUTE}.${category}`;

export const sectionBack = (category: SettingsCategory) =>
  pageLink(isDirectCategory(category) ? HOME_ROUTE : categoryRoute(category));

interface SectionOptions<T> extends Omit<FormOptions<T>, 'path' | 'back' | 'id' | 'description'> {
  id: string;
  title: string;
  emoji: string;
  category: SettingsCategory;
  description: string;
  intro?: Resolvable<T, string | null>;
  order?: number;
  summary?: (values: T, ctx: RenderContext) => string | null | Promise<string | null>;
  status?: (values: T) => boolean;
  routes?: Route[];
  access?: 'owner';
}

export const OWNER_ONLY = 'Only the server owner can change these.';

const ownerOnly = (route: Route) =>
  guarded(route, (ctx) => {
    if (ctx.member.id !== ctx.guild.ownerId) throw new UserError(OWNER_ONLY);
    return true;
  });

export function defineSection<T>(options: SectionOptions<T>): SettingsSection {
  const form = defineForm<T>({
    ...options,
    description: options.intro ?? options.description,
    path: () => [options.title],
    back: () => ({ page: sectionBack(options.category) }),
    footer: options.access === 'owner' ? `${spaced.crownYellow}${OWNER_ONLY}` : options.footer,
  });
  const routes = [...form.routes, ...(options.routes ?? [])];

  return {
    id: options.id,
    title: options.title,
    emoji: options.emoji,
    category: options.category,
    description: options.description,
    order: options.order ?? 0,
    page: form.page,
    routes: options.access === 'owner' ? routes.map(ownerOnly) : routes,
    summary: options.summary ? async (ctx) => options.summary!(await options.store.load(ctx, ''), ctx) : undefined,
    status: options.status ? async (ctx) => options.status!(await options.store.load(ctx, '')) : undefined,
  };
}

export function featureStore<F extends SettingsFeature>(feature: F): FormStore<SettingsOf<F>> {
  return {
    load: (ctx) => ctx.settings(feature),
    save: (ctx, _arg, change) => ctx.update(feature, async (current) => (await change(current)) as SettingsPatch<F>),
  };
}
