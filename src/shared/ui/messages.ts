import { type ActionRowBuilder, type APIEmbed, ContainerBuilder, EmbedBuilder, MediaGalleryBuilder, type MessageActionRowComponentBuilder, MessageFlags, SectionBuilder, SeparatorSpacingSize, TextDisplayBuilder } from 'discord.js';
import { isImageUrl, truncate } from '../utils/strings';
import { brand, colorNumber } from '../brand';


export interface StoredEmbed {
  title?: string;
  description?: string;
  color?: string;
  thumbnail?: string;
  image?: string;
  author?: { name?: string; iconUrl?: string };
  footer?: { text?: string; iconUrl?: string };
}

const embedColor = (embed: StoredEmbed, options: RenderOptions) =>
  colorNumber(embed.color || options.color || brand().embedColor);

export interface StoredMessage {
  content?: string | null;
  embed?: StoredEmbed;
  useContainer?: boolean;
}

export interface RenderOptions {
  format?: (text: string) => string;
  formatUrl?: (url: string) => string;
  image?: string;
  /** The color of an embed that has none, instead of the brand's */
  color?: string;
  components?: ActionRowBuilder<MessageActionRowComponentBuilder>[];
  fallback?: StoredMessage;
}

export interface RenderedMessage {
  content?: string;
  embeds?: EmbedBuilder[];
  components?: (ContainerBuilder | TextDisplayBuilder | ActionRowBuilder<MessageActionRowComponentBuilder>)[];
  flags?: MessageFlags.IsComponentsV2;
}

export function isEmbedEmpty(embed: StoredEmbed | undefined): boolean {
  if (!embed) return true;
  return !(
    embed.title ||
    embed.description ||
    embed.image ||
    embed.thumbnail ||
    embed.author?.name ||
    embed.footer?.text
  );
}

const url = (value: string | undefined, options: RenderOptions) => {
  if (!value) return undefined;
  const filled = (options.formatUrl ?? options.format ?? ((text: string) => text))(value).trim();
  return isImageUrl(filled) ? filled : undefined;
};

const EMBED_TEXT_LIMIT = 6000;
const V2_TEXT_LIMIT = 4000;

export function toApiEmbed(embed: StoredEmbed, options: RenderOptions = {}): APIEmbed | null {
  const format = options.format ?? ((text: string) => text);
  const api: APIEmbed = {};
  const title = embed.title ? truncate(format(embed.title), 256) : '';
  const author = embed.author?.name ? truncate(format(embed.author.name), 256) : '';
  const footer = embed.footer?.text ? truncate(format(embed.footer.text), 2048) : '';
  const room = EMBED_TEXT_LIMIT - title.length - author.length - footer.length;
  const description = embed.description ? truncate(format(embed.description), Math.min(4096, room)) : '';

  if (title.trim()) api.title = title;
  if (description.trim()) api.description = description;
  const thumbnail = url(embed.thumbnail, options);
  if (thumbnail) api.thumbnail = { url: thumbnail };
  const image = options.image ?? url(embed.image, options);
  if (image) api.image = { url: image };
  if (author.trim()) api.author = { name: author, icon_url: url(embed.author?.iconUrl, options) };
  if (footer.trim()) api.footer = { text: footer, icon_url: url(embed.footer?.iconUrl, options) };
  if (!Object.keys(api).length) return null;
  api.color = embedColor(embed, options);
  return api;
}

export function isRenderedEmpty(message: RenderedMessage): boolean {
  return !message.content && !message.embeds?.length && !message.components?.length;
}

export function renderMessage(stored: StoredMessage, options: RenderOptions = {}): RenderedMessage {
  const rendered = renderOnce(stored, options);
  if (options.fallback && isRenderedEmpty(rendered))
    return renderOnce({ ...options.fallback, useContainer: stored.useContainer }, options);
  return rendered;
}

function renderOnce(message: StoredMessage, options: RenderOptions): RenderedMessage {
  const format = options.format ?? ((text: string) => text);
  const formatted = message.content ? format(message.content).trim() : '';
  const content = formatted ? truncate(formatted, 2000) : undefined;

  if (!message.useContainer) {
    const embed = message.embed ? toApiEmbed(message.embed, options) : null;
    const withImage = embed ?? (options.image ? { image: { url: options.image } } : null);
    if (!content && !withImage && !options.components?.length) return {};
    return {
      ...(content ? { content } : {}),
      ...(withImage ? { embeds: [new EmbedBuilder(withImage)] } : {}),
      ...(options.components?.length ? { components: options.components } : {}),
    };
  }

  const embed = message.embed ?? {};
  const container = new ContainerBuilder();
  const author = embed.author?.name ? `-# ${truncate(format(embed.author.name), 256)}` : null;
  const title = embed.title ? `## ${truncate(format(embed.title), 256)}` : null;
  const footer = embed.footer?.text ? `-# ${truncate(format(embed.footer.text), 500)}` : null;
  const room =
    V2_TEXT_LIMIT - (content?.length ?? 0) - (author?.length ?? 0) - (title?.length ?? 0) - (footer?.length ?? 0) - 10;
  const description = embed.description ? truncate(format(embed.description), Math.max(0, room)) : null;
  const heading = [author, title].filter((value): value is string => !!value?.trim()).join('\n');
  const thumbnail = url(embed.thumbnail, options);
  const image = options.image ?? url(embed.image, options);

  container.setAccentColor(embedColor(embed, options));
  const blocks = [heading, description?.trim() ? description : null].filter((value): value is string => !!value);
  blocks.forEach((block, i) => {
    if (i) container.addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small));
    const text = new TextDisplayBuilder().setContent(block);
    if (i === 0 && thumbnail)
      container.addSectionComponents(
        new SectionBuilder()
          .addTextDisplayComponents(text)
          .setThumbnailAccessory((accessory) => accessory.setURL(thumbnail)),
      );
    else container.addTextDisplayComponents(text);
  });
  if (!blocks.length && thumbnail)
    container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems((item) => item.setURL(thumbnail)));
  if (image) container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems((item) => item.setURL(image)));
  if (footer) container.addTextDisplayComponents(new TextDisplayBuilder().setContent(footer));
  if (options.components?.length && container.components.length)
    container.addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small));
  for (const row of options.components ?? []) container.addActionRowComponents(row);

  const components: (ContainerBuilder | TextDisplayBuilder)[] = [];
  if (content) components.push(new TextDisplayBuilder().setContent(content));
  if (container.components.length) components.push(container);
  return components.length ? { components, flags: MessageFlags.IsComponentsV2 } : {};
}
