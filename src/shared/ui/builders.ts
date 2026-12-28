import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type Client, type MessageActionRowComponentBuilder } from 'discord.js';
import { uiEmojis } from '../../emojis/EmojiStore';
import { usableEmoji } from '../utils/discord';
import { truncate } from '../utils/strings';


export function toggleButton(on: boolean, colored = false, suffix = '') {
  const { emojis } = uiEmojis();
  return new ButtonBuilder()
    .setStyle(on ? (colored ? ButtonStyle.Danger : ButtonStyle.Secondary) : ButtonStyle.Success)
    .setEmoji(on ? emojis.switchOffButton : emojis.switchOnButton)
    .setLabel(`${on ? 'Disable' : 'Enable'}${suffix}`);
}

export function button(
  customId: string,
  label: string,
  options: { emoji?: string; style?: ButtonStyle; disabled?: boolean } = {},
) {
  const builder = new ButtonBuilder()
    .setCustomId(customId)
    .setLabel(truncate(label, 80))
    .setStyle(options.style ?? ButtonStyle.Secondary)
    .setDisabled(options.disabled ?? false);
  if (options.emoji) builder.setEmoji(options.emoji);
  return builder;
}

export function storedButton(
  client: Client,
  customId: string,
  look: { label: string | null; emoji: string | null; style: number },
  fallback: string,
) {
  const builder = new ButtonBuilder().setCustomId(customId).setStyle(look.style as ButtonStyle);
  const emoji = usableEmoji(client, look.emoji);
  const label = look.label?.trim() || (emoji ? null : fallback);
  if (emoji) builder.setEmoji(emoji);
  if (label) builder.setLabel(truncate(label, 80));
  return builder;
}

export function row<T extends MessageActionRowComponentBuilder>(...components: (T | null | undefined | false)[]) {
  return new ActionRowBuilder<T>().setComponents(components.filter((c): c is T => !!c));
}

export function linkButton(url: string, label: string, options: { emoji?: string; disabled?: boolean } = {}) {
  const builder = new ButtonBuilder()
    .setStyle(ButtonStyle.Link)
    .setURL(url)
    .setLabel(truncate(label, 80))
    .setDisabled(options.disabled ?? false);
  if (options.emoji) builder.setEmoji(options.emoji);
  return builder;
}

export const MAX_COMPONENTS = 40;

/** The components directly inside one, including those in a collapsible's items and an overflow menu's groups */
export function childComponents<T extends object>(component: T): T[] {
  type Nested = { components?: T[]; accessory?: T };
  const { components = [], accessory, items = [], groups = [] } = component as Nested & { items?: Nested[]; groups?: Nested[] };
  return [
    ...components,
    ...(accessory ? [accessory] : []),
    ...[...items, ...groups].flatMap((part) => part.components ?? []),
  ];
}

export function countComponents(component: object): number {
  return childComponents(component).reduce((sum, child) => sum + countComponents(child), 1);
}
