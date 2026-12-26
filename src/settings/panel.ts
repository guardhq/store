import { type ActionRowBuilder, type AnySelectMenuInteraction, type ButtonInteraction, type Client, type ContainerBuilder, type Guild, type GuildMember, type MenuActionItemInteraction, type MessageActionRowComponentBuilder, MessageFlags, type ModalBuilder, type ModalSubmitInteraction } from 'discord.js';
import type { SettingsFeature, SettingsOf, SettingsPatch } from './registry';
import { errorText, successText, warnText } from '../shared/ui';
import { truncate } from '../shared/utils';


export const CUSTOM_ID_PREFIX = 'cfg';
export const MAX_CUSTOM_ID_LENGTH = 100;

export type PanelInteraction =
  | ButtonInteraction<'cached'>
  | AnySelectMenuInteraction<'cached'>
  | MenuActionItemInteraction<'cached'>
  | ModalSubmitInteraction<'cached'>;

export interface PanelPayload {
  components: (ContainerBuilder | ActionRowBuilder<MessageActionRowComponentBuilder>)[];
  flags: MessageFlags.IsComponentsV2;
  allowedMentions: { parse: [] };
}

export type SettingsChange<F extends SettingsFeature> =
  | SettingsPatch<F>
  | ((current: SettingsOf<F>) => SettingsPatch<F> | Promise<SettingsPatch<F>>);

export interface RenderContext {
  readonly guild: Guild;
  readonly locked?: boolean;
  readonly client: Client<true>;
  settings<F extends SettingsFeature>(feature: F): Promise<SettingsOf<F>>;
  memo<V>(key: string, load: () => Promise<V>): Promise<V>;
  remember(key: string, value: unknown): void;
  forget(key: string): void;
}

export type NoticeKind = 'error' | 'warn' | 'success';

export interface PanelContext extends RenderContext {
  readonly interaction: PanelInteraction;
  readonly member: GuildMember;
  readonly arg: string;
  readonly values: string[];
  update<F extends SettingsFeature>(feature: F, change: SettingsChange<F>): Promise<SettingsOf<F>>;
  show(page: Page, arg?: string): Promise<void>;
  showModal(modal: ModalBuilder): Promise<void>;
  notice(message: string, kind?: NoticeKind | boolean): Promise<void>;
  readonly answered: boolean;
}

export interface Page {
  readonly kind: 'page';
  readonly route: string;
  render(ctx: RenderContext, arg: string): PanelPayload | Promise<PanelPayload>;
  customId(arg?: string): string;
}

export interface Action {
  readonly kind: 'action';
  readonly route: string;
  readonly defer: boolean;
  readonly readOnly?: boolean;
  run(ctx: PanelContext): unknown;
  customId(arg?: string): string;
}

export type Route = Page | Action;

export type PageLink = Pick<Page, 'route' | 'customId'>;

export function pageLink(route: string): PageLink {
  return { route, customId: (arg) => customId(route, arg) };
}

export type ModalContext = PanelContext & { interaction: ModalSubmitInteraction<'cached'> };

export function customId(route: string, arg = ''): string {
  const id = `${CUSTOM_ID_PREFIX}:${route}:${arg}`;
  if (id.length > MAX_CUSTOM_ID_LENGTH)
    throw new Error(`Custom id "${id}" is longer than ${MAX_CUSTOM_ID_LENGTH} characters.`);
  return id;
}

export function parseCustomId(id: string): { route: string; arg: string } | null {
  const match = /^cfg:([^:]+):(.*)$/.exec(id);
  return match ? { route: match[1]!, arg: match[2]! } : null;
}

export function definePage(route: string, render: Page['render']): Page {
  return { kind: 'page', route, render, customId: (arg) => customId(route, arg) };
}

export function defineAction(
  route: string,
  run: Action['run'],
  options: { defer?: boolean; readOnly?: boolean } = {},
): Action {
  return {
    kind: 'action',
    route,
    run,
    defer: options.defer ?? true,
    readOnly: options.readOnly,
    customId: (arg) => customId(route, arg),
  };
}

/** Checks something before an action runs. `allows` answers the admin itself when it returns false. Pages stay open to look at */
export function guarded(route: Route, allows: (ctx: PanelContext) => boolean | Promise<boolean>): Route {
  if (route.kind === 'page') return route;
  return {
    ...route,
    run: async (ctx) => {
      if (await allows(ctx)) return route.run(ctx);
    },
  };
}

export const isAnswered = (interaction: PanelInteraction) => interaction.deferred || interaction.replied;

export async function acknowledge(interaction: PanelInteraction) {
  if (!isAnswered(interaction)) await interaction.deferUpdate();
}

const NOTICE_TEXT: Record<NoticeKind, (message: string) => string> = {
  error: errorText,
  warn: warnText,
  success: successText,
};

export async function notice(interaction: PanelInteraction, message: string, kind: NoticeKind | boolean = 'error') {
  const text = NOTICE_TEXT[kind === true ? 'success' : kind === false ? 'error' : kind];
  await acknowledge(interaction).catch(() => null);
  await interaction
    .followUp({ content: truncate(text(message), 2000), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } })
    .catch(() => null);
}
