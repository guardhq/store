import { ActionRowBuilder, APISelectMenuOption, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageActionRowComponentBuilder, MessageFlags, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder } from 'discord.js';
import { branch, button, countComponents, leadGap, MAX_COMPONENTS, row, toggleButton } from '../shared/ui';
import { chunk, codeblock, emojiObject, truncate } from '../shared/utils';
import { customId, Page, PageLink, PanelPayload, Route } from './panel';
import { brand, colorNumber } from '../shared/brand';
import { emojiGap, emojis } from './theme';


export type ViewItem =
  | SectionBuilder
  | TextDisplayBuilder
  | ActionRowBuilder<MessageActionRowComponentBuilder>
  | SeparatorBuilder;

const MAX_CONTAINER_CHILDREN = 10;
const MAX_ROW_BUTTONS = 5;

export const MAX_PAGE_ITEMS = MAX_CONTAINER_CHILDREN - 2;
export const HOME_ROUTE = 'home';
export const EXIT_ROUTE = 'exit';

export const accentColor = () => colorNumber(brand().accent);

interface ViewOptions {
  path: readonly string[];
  emoji?: string;
  description?: string | null | false;
  button?: ButtonBuilder | null;
  items: readonly (ViewItem | null | undefined | false)[];
  footer?: string | null | false;
  nav?: readonly (ButtonBuilder | null | undefined | false)[];
}

export function view(options: ViewOptions): PanelPayload {
  const title = options.path.length ? options.path.join(' / ') : 'Settings';
  const header = `### ${withEmoji(options.emoji, title)}${options.description ? `\n${options.description}` : ''}`;

  const items = options.items.filter((item): item is ViewItem => !!item);
  fitText(items, MAX_PAGE_TEXT - header.length - (options.footer ? options.footer.length : 0));
  const container = new ContainerBuilder().setAccentColor(accentColor());
  if (options.button)
    container.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents(text(header)).setButtonAccessory(options.button),
    );
  else container.addTextDisplayComponents(text(header));
  container.addSeparatorComponents(separator());
  for (const item of items) addItem(container, item);
  if (options.footer) container.addTextDisplayComponents(text(`-# ${options.footer}`));

  if (container.components.length > MAX_CONTAINER_CHILDREN) {
    throw new Error(
      `The page "${options.path.join(' / ')}" has ${container.components.length} components. ` +
        `A container holds at most ${MAX_CONTAINER_CHILDREN}.`,
    );
  }

  const nav = (options.nav ?? []).filter((b): b is ButtonBuilder => !!b);
  const components = [container, ...chunk(nav, MAX_ROW_BUTTONS).map((buttons) => row(...buttons))];
  const total = components.reduce((sum, component) => sum + countComponents(component.toJSON()), 0);
  if (total > MAX_COMPONENTS)
    throw new Error(`The page "${options.path.join(' / ')}" has ${total} components. A message holds at most ${MAX_COMPONENTS}.`);
  return { components, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

const MAX_PAGE_TEXT = 3900;

function fitText(items: readonly ViewItem[], budget: number) {
  const texts = items.flatMap((item) =>
    item instanceof TextDisplayBuilder
      ? [item]
      : item instanceof SectionBuilder
        ? item.components.filter((c): c is TextDisplayBuilder => c instanceof TextDisplayBuilder)
        : [],
  );
  const length = (t: TextDisplayBuilder) => t.data.content?.length ?? 0;
  let total = texts.reduce((sum, t) => sum + length(t), 0);
  while (total > budget && texts.length) {
    const longest = texts.reduce((a, b) => (length(b) > length(a) ? b : a));
    const cut = Math.max(50, length(longest) - (total - budget));
    if (cut >= length(longest)) break;
    total -= length(longest) - cut;
    longest.setContent(truncate(longest.data.content ?? '', cut));
  }
}

function addItem(container: ContainerBuilder, item: ViewItem) {
  if (item instanceof SectionBuilder) container.addSectionComponents(item);
  else if (item instanceof TextDisplayBuilder) container.addTextDisplayComponents(item);
  else if (item instanceof SeparatorBuilder) container.addSeparatorComponents(item);
  else container.addActionRowComponents(item);
}

export function text(content: string) {
  return new TextDisplayBuilder().setContent(content || '\u200b');
}

function separator(divider = true) {
  return new SeparatorBuilder().setDivider(divider).setSpacing(SeparatorSpacingSize.Small);
}

export const divider = () => separator();

export const withEmoji = (emoji: string | null | undefined, label: string) =>
  emoji ? `${emoji}${emojiGap(emoji)}${label}` : label;

const MENTION = /<(?:@[&!]?|#)\d+>/;
const CUSTOM_EMOJI = /<a?:\w+:\d+>/g;
const MAX_VALUE_LINES = 3;
const MAX_INLINE_LENGTH = 15;

function isTinyValue(value: string) {
  const plain = value
    .replace(CUSTOM_EMOJI, 'e')
    .replace(/[*_`~]/g, '')
    .trim();
  return !MENTION.test(value) && !/^in /i.test(plain) && !plain.includes('://') && plain.length <= MAX_INLINE_LENGTH;
}

export function field(options: {
  label: string;
  value?: string | null;
  count?: string;
  hint?: string | null;
  emoji?: string;
  stacked?: boolean;
  lines?: number;
  stem?: boolean;
  button: ButtonBuilder;
}) {
  const max = options.lines ?? MAX_VALUE_LINES;
  const valueLines = options.value ? truncate(options.value, 600).split('\n') : [];
  const shown =
    valueLines.length > max
      ? [...valueLines.slice(0, max - 1), `*and ${valueLines.length - max + 1} more*`]
      : valueLines;
  const value = shown[0] ?? '';
  const inline = !options.stacked && options.count === undefined && !options.stem && shown.length === 1 && isTinyValue(value);
  const code = !inline && !!shown.length && options.value!.includes('```');
  const lines = [
    inline
      ? `${withEmoji(options.emoji, `**${options.label}:**`)}${leadGap(value)}${value}`
      : withEmoji(
          options.emoji,
          options.count === undefined ? `**${options.label}**` : `**${options.label}:** ${options.count}`,
        ),
    code && options.hint ? hintLines(options.hint) : null,
    inline || !shown.length ? null : code ? truncate(options.value!, 600) : branch(shown),
    !code && options.hint ? hintLines(options.hint) : null,
  ].filter(Boolean);
  return new SectionBuilder().addTextDisplayComponents(text(lines.join('\n'))).setButtonAccessory(options.button);
}

const MESSAGE_LINES = 3;
const MESSAGE_WIDTH = 70;

export function messageBlock(value: string) {
  const lines = value.split('\n').flatMap((line) => line.match(new RegExp(`.{1,${MESSAGE_WIDTH}}`, 'gu')) ?? ['']);
  const more = lines.length - MESSAGE_LINES;
  const shown = lines.slice(0, MESSAGE_LINES);
  if (more > 0) shown.push(`… and ${more} more line${more === 1 ? '' : 's'}`);
  return codeblock(shown.join('\n'));
}

export const hintLines = (hint: string) =>
  truncate(hint, 300)
    .split('\n')
    .map((line) => `-# ${line}`)
    .join('\n');

export function itemRow<T extends MessageActionRowComponentBuilder>(...components: (T | null | undefined | false)[]) {
  return row(...components);
}

export function editButton(
  target: Pick<Route, 'customId'>,
  arg?: string,
  options: { label?: string; disabled?: boolean } = {},
) {
  return button(target.customId(arg), options.label ?? 'Edit', {
    emoji: emojis.pencil,
    style: ButtonStyle.Secondary,
    disabled: options.disabled,
  });
}

export function openButton(
  target: Pick<Route, 'customId'>,
  arg?: string,
  options: { label?: string; disabled?: boolean; emoji?: string } = {},
) {
  return button(target.customId(arg), options.label ?? 'Open', {
    emoji: options.emoji ?? emojis.next,
    style: ButtonStyle.Secondary,
    disabled: options.disabled,
  });
}

export function switchButton(
  value: boolean,
  target: Pick<Route, 'customId'>,
  arg?: string,
  disabled = false,
  colored = false,
  suffix = '',
) {
  return toggleButton(value, colored, suffix).setCustomId(target.customId(arg)).setDisabled(disabled);
}

export function actionButton(
  target: Pick<Route, 'customId'>,
  label: string,
  options: {
    arg?: string;
    emoji?: string;
    style?: ButtonStyle;
    disabled?: boolean;
  } = {},
) {
  return button(target.customId(options.arg), label, {
    emoji: options.emoji,
    style: options.style ?? ButtonStyle.Secondary,
    disabled: options.disabled,
  });
}

export function navButtons(
  back: { page: PageLink; arg?: string; close?: boolean } | null,
  ...extra: (ButtonBuilder | null | undefined | false)[]
) {
  const backToHome = back?.page.route === HOME_ROUTE;
  const buttons = extra.filter((b): b is ButtonBuilder => !!b);
  const isDelete = (b: ButtonBuilder) => (b.data as { style?: ButtonStyle }).style === ButtonStyle.Danger;
  return [
    back
      ? button(back.page.customId(back.arg), 'Back', {
          emoji: emojis.back,
          style: ButtonStyle.Secondary,
        })
      : null,
    back && !backToHome
      ? button(customId(HOME_ROUTE), 'Home', {
          emoji: emojis.home,
          style: ButtonStyle.Secondary,
        })
      : null,
    !back || backToHome || back.close
      ? button(customId(EXIT_ROUTE), 'Close', {
          emoji: emojis.leaveRed,
          style: ButtonStyle.Secondary,
        })
      : null,
    ...buttons.filter((b) => !isDelete(b)),
    ...buttons.filter(isDelete),
  ];
}

export function listButtons(
  page: Pick<Route, 'customId'>,
  current: number,
  pages: number,
  addButton: ButtonBuilder,
  arg: (at: string) => string = (at) => at,
) {
  const flip = (at: string, emoji: string, disabled: boolean) =>
    new ButtonBuilder()
      .setCustomId(page.customId(arg(at)))
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(emoji)
      .setDisabled(disabled);
  return itemRow(
    flip('1f', emojis.first, current <= 1),
    flip(String(current - 1), emojis.back, current <= 1),
    addButton,
    flip(String(current + 1), emojis.next, current >= pages),
    flip(`${pages}l`, emojis.last, current >= pages),
  );
}

export function navOption(
  page: Page,
  label: string,
  options: {
    emoji?: string;
    description?: string;
    arg?: string;
    default?: boolean;
  } = {},
): APISelectMenuOption {
  return {
    label: truncate(label, 100),
    value: `${page.route}|${options.arg ?? ''}`,
    ...(options.emoji ? { emoji: emojiObject(options.emoji) } : {}),
    ...(options.description ? { description: truncate(options.description, 100) } : {}),
    ...(options.default ? { default: true } : {}),
  };
}
