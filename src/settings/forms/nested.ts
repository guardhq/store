import type { BooleanKey, FieldDef, FieldHost, FormStore, InputFieldDef, KeysOfType } from './types';
import { isEmbedEmpty, type RenderedMessage, type StoredEmbed } from '../../shared/ui/messages';
import { actionButton, editButton, field, openButton, type ViewItem } from '../view';
import { defineAction, type PanelContext, type RenderContext } from '../panel';
import { assertConfirmed, confirmModal, modalActions } from '../blocks';
import { ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { inlineCode, isImageUrl, truncate } from '../../shared/utils';
import { defineField, fieldLine } from './fields/shared';
import { createFields, defineForm } from './form';
import { UserError } from '../../shared/errors';
import type { FieldBuilder } from './fields';
import { inputModal } from './fields/inputs';
import { emojis, spaced } from '../theme';
import { onOff } from '../../shared/ui';


export type EmbedKey<T> = KeysOfType<T, StoredEmbed>;
export type ObjectKey<T> = KeysOfType<T, Record<string, unknown>>;

function nestedStore<T, V>(host: FieldHost<T>, from: (value: T) => V, to: (value: V) => Partial<T>): FormStore<V> {
  return {
    load: async (ctx, arg) => from(await host.store.load(ctx, arg)),
    save: async (ctx, arg, change) => {
      const saved = await host.store.save(ctx, arg, async (current) => {
        const value = from(current);
        return to({ ...value, ...(await change(value)) });
      });
      return from(saved);
    },
  };
}

interface ObjectFieldOptions<T, V> {
  emoji?: string;
  stacked?: boolean;
  hint?: string;
  description?: string;
  summary?: (value: V) => string | null;
  when?: (values: T, ctx: RenderContext) => boolean;
  locked?: (value: V) => boolean;
  nav?: (value: V, ctx: RenderContext, arg: string) => (ButtonBuilder | null)[];
  modal?: boolean;
  note?: string;
}

export function objectField<T, K extends ObjectKey<T>>(
  key: K,
  label: string,
  fields: (f: FieldBuilder<T[K]>) => FieldDef<T[K]>[],
  options: ObjectFieldOptions<T, T[K]> = {},
): FieldDef<T> {
  const line = (values: T, button: ButtonBuilder) =>
    fieldLine(label, options, values, { value: options.summary?.(values[key]) ?? null, button });
  const nested = (host: FieldHost<T>) =>
    nestedStore<T, T[K]>(
      host,
      (values) => values[key],
      (value) => ({ [key]: value }) as unknown as Partial<T>,
    );
  if (options.modal) return modalObjectField(key, label, nested, fields, options, line);

  return defineField(key, label, { when: options.when }, (host) => {
    const form = defineForm<T[K]>({
      id: `${host.prefix}.o.${key}`,
      store: nested(host),
      path: (arg) => [...host.path(arg), label],
      emoji: options.emoji,
      description: options.description,
      back: (arg) => ({ page: host.page(), arg }),
      fields,
      locked: options.locked,
      nav: options.nav,
    });
    return {
      routes: form.routes,
      item: (values, _ctx, arg, disabled) => line(values, openButton(form.page, arg, { disabled })),
    };
  });
}

function modalObjectField<T, K extends ObjectKey<T>>(
  key: K,
  label: string,
  nested: (host: FieldHost<T>) => FormStore<T[K]>,
  fields: (f: FieldBuilder<T[K]>) => FieldDef<T[K]>[],
  options: ObjectFieldOptions<T, T[K]>,
  line: (values: T, button: ButtonBuilder) => ViewItem,
): FieldDef<T> {
  const inputs = fields(createFields<T[K]>()).filter((def): def is InputFieldDef<T[K]> => 'input' in def);
  const form = inputModal(key, label, inputs, options.note);
  const disabled = (values: T) => !!options.locked?.(values[key]);
  return defineField(key, label, { when: options.when, disabled }, (host) => {
    const store = nested(host);
    const edit = modalActions(`${host.prefix}.om.${key}`, {
      build: async (ctx, arg) => form.build(await store.load(ctx, arg), ctx),
      submit: async (ctx, arg) => {
        await store.save(ctx, arg, (current) => form.read(current, ctx));
        await ctx.show(host.page(), arg);
      },
    });
    return {
      routes: edit.routes,
      item: (values, _ctx, arg, disabled) => line(values, editButton(edit.open, arg, { disabled })),
    };
  });
}

export type StoredButton = { label: string; emoji: string | null; style: 1 | 2 | 3 | 4 };
export type ButtonKey<T> = KeysOfType<T, StoredButton> & ObjectKey<T>;

const BUTTON_COLORS: { label: string; value: StoredButton['style'] }[] = [
  { label: 'Blue', value: 1 },
  { label: 'Grey', value: 2 },
  { label: 'Green', value: 3 },
  { label: 'Red', value: 4 },
];

export type ButtonLookOptions<T, V> = Pick<ObjectFieldOptions<T, V>, 'emoji' | 'stacked' | 'hint' | 'when' | 'note'> & {
  extra?: (f: FieldBuilder<V>) => InputFieldDef<V>[];
};

export function buttonLookField<T, K extends ButtonKey<T>>(
  key: K,
  label: string,
  { extra, ...options }: ButtonLookOptions<T, T[K]> = {},
): FieldDef<T> {
  const look = createFields<StoredButton>();
  const inputs = [
    look.text('label', 'Label', { max: 80, fallback: '' }),
    look.emoji('emoji', 'Emoji'),
    look.choice('style', 'Color', BUTTON_COLORS, { select: true }),
  ] as unknown as InputFieldDef<T[K]>[];
  return objectField<T, K>(key, label, (f) => [...inputs, ...(extra?.(f) ?? [])], {
    ...options,
    modal: true,
    summary: (value) => {
      const button = value as StoredButton;
      const color = BUTTON_COLORS.find((choice) => choice.value === button.style)?.label ?? 'Grey';
      return `${button.emoji ?? ''} **${truncate(button.label || 'No label', 60)}** · ${color}`.trim();
    },
  });
}

interface FlatEmbed {
  title: string | null;
  description: string | null;
  color: string | null;
  authorName: string | null;
  authorIcon: string | null;
  footerText: string | null;
  footerIcon: string | null;
  thumbnail: string | null;
  image: string | null;
  useContainer: boolean;
  locked: boolean;
}

const parts = (entries: [string, string | null][]) =>
  entries
    .map(([label, value]) =>
      value
        ? `${spaced.checkGreen}**${label}** ${inlineCode(truncate(value.split('\n')[0]!, 50))}`
        : `${spaced.crossRed}**${label}** *not set*`,
    )
    .join('\n');

const flatten = (embed: StoredEmbed): FlatEmbed => ({
  title: embed.title ?? null,
  description: embed.description ?? null,
  color: embed.color ?? null,
  authorName: embed.author?.name ?? null,
  authorIcon: embed.author?.iconUrl ?? null,
  footerText: embed.footer?.text ?? null,
  footerIcon: embed.footer?.iconUrl ?? null,
  thumbnail: embed.thumbnail ?? null,
  image: embed.image ?? null,
  useContainer: false,
  locked: false,
});

const nest = (flat: FlatEmbed): StoredEmbed => {
  const embed: StoredEmbed = {};
  if (flat.title) embed.title = flat.title;
  if (flat.description) embed.description = flat.description;
  if (flat.color) embed.color = flat.color;
  if (flat.thumbnail) embed.thumbnail = flat.thumbnail;
  if (flat.image) embed.image = flat.image;
  if (flat.authorName)
    embed.author = { name: flat.authorName, ...(flat.authorIcon ? { iconUrl: flat.authorIcon } : {}) };
  if (flat.footerText)
    embed.footer = { text: flat.footerText, ...(flat.footerIcon ? { iconUrl: flat.footerIcon } : {}) };
  return embed;
};

export interface EmbedEditorOptions<T> {
  variables?: string;
  urlVariables?: readonly string[];
  preview?: (ctx: PanelContext, values: T) => Promise<RenderedMessage> | RenderedMessage;
  hint?: string;
  emoji?: string;
  stacked?: boolean;
  when?: (values: T, ctx: RenderContext) => boolean;
  container?: { key: BooleanKey<T>; hint: string };
  fallback?: StoredEmbed;
}

export function embedField<T>(key: EmbedKey<T>, label: string, options: EmbedEditorOptions<T> = {}): FieldDef<T> {
  const checkUrl = (field: string) => (value: string | null) => {
    if (!value) return;
    if (options.urlVariables?.includes(value) || (/^https?:/i.test(value) && isImageUrl(value))) return;
    const variables = options.urlVariables?.length
      ? ` or one of ${options.urlVariables.map((v) => `\`${v}\``).join(', ')}`
      : '';
    throw new UserError(`**${field}** must be a link starting with \`https://\`${variables}.`);
  };

  const checkIcon = (field: string, part: 'authorName' | 'footerText', name: string) =>
    (value: string | null, _ctx: PanelContext, embed: FlatEmbed) => {
      checkUrl(field)(value);
      if (value && !embed[part]) throw new UserError(`Set the **${name}** text first: Discord hides an icon without it.`);
    };

  return defineField(key, label, { when: options.when }, (host) => {
    const container = options.container?.key;
    const shown = (values: T): StoredEmbed => {
      const embed = values[key] as StoredEmbed;
      return options.fallback && isEmbedEmpty(embed) ? { ...options.fallback, ...embed } : embed;
    };
    const store = nestedStore<T, FlatEmbed>(
      host,
      (values) => ({
        ...flatten(shown(values)),
        useContainer: container ? (values[container] as boolean) : false,
        locked: !!host.locked?.(values),
      }),
      (flat) => ({ [key]: nest(flat), ...(container ? { [container]: flat.useContainer } : {}) }) as Partial<T>,
    );

    const id = `${host.prefix}.em.${key}`;
    const reset = modalActions(`${id}.reset`, {
      build: () =>
        confirmModal(
          'Reset the Embed?',
          options.fallback
            ? 'It goes back to the default. Your text, images and color are lost.'
            : 'The embed goes back to empty. Its text, images and color are lost.',
          'reset',
        ),
      submit: async (ctx, arg) => {
        assertConfirmed(ctx.interaction, 'reset');
        await store.save(ctx, arg, () => ({
          title: null,
          description: null,
          color: null,
          authorName: null,
          authorIcon: null,
          footerText: null,
          footerIcon: null,
          thumbnail: null,
          image: null,
        }));
        await ctx.show(form.page, arg);
        await ctx.notice(options.fallback ? 'The default is back.' : 'The embed is cleared.', true);
      },
    });
    const preview = options.preview
      ? defineAction(
          `${id}.preview`,
          async (ctx) => {
            const message = await options.preview!(ctx, await host.store.load(ctx, ctx.arg));
            await ctx.interaction.followUp({
              ...message,
              flags: (message.flags ?? 0) | MessageFlags.Ephemeral,
              allowedMentions: { parse: [] },
            });
          },
          { readOnly: true },
        )
      : null;

    const form = defineForm<FlatEmbed>({
      id,
      store,
      path: (arg) => [...host.path(arg), label],
      emoji: emojis.palette,
      description: 'Each part is optional. Press **Preview** to see it as it would be sent.',
      back: (arg) => ({ page: host.page(), arg }),
      locked: (embed) => embed.locked,
      nav: (_values, ctx, arg) => [
        preview && actionButton(preview, 'Preview', { arg, emoji: emojis.media }),
        actionButton(reset.open, 'Reset', {
          arg,
          emoji: emojis.redo,
          style: ButtonStyle.Danger,
          disabled: ctx.locked,
        }),
      ],
      fields: (f) => [
        f.multi(
          'text',
          'Text',
          [
            f.text('title', 'Title', { max: 256 }),
            f.text('authorName', 'Author', { max: 256 }),
            f.text('description', 'Description', { max: 4000, paragraph: true }),
            f.text('footerText', 'Footer', {
              max: 2048,
              // Read last, so `embed` already holds this modal's other parts
              validate: (footer, _ctx, embed) => {
                const total = [embed.title, embed.authorName, embed.description, footer].join('').length;
                if (total > 6000)
                  throw new UserError(`An embed's text can be up to 6000 characters in all. This is ${total}.`);
              },
            }),
          ],
          {
            emoji: emojis.notes,
            stacked: true,
            lines: 4,
            note: options.variables,
            display: (e) =>
              parts([
                ['Title', e.title],
                ['Author', e.authorName],
                ['Description', e.description],
                ['Footer', e.footerText],
              ]),
          },
        ),
        f.multi(
          'images',
          'Images',
          [
            f.text('authorIcon', 'Author Icon Link', { max: 500, validate: checkIcon('Author Icon', 'authorName', 'Author') }),
            f.text('footerIcon', 'Footer Icon Link', { max: 500, validate: checkIcon('Footer Icon', 'footerText', 'Footer') }),
            f.text('thumbnail', 'Thumbnail Link', { max: 500, validate: checkUrl('Thumbnail') }),
            f.text('image', 'Image Link', { max: 500, validate: checkUrl('Image') }),
          ],
          {
            emoji: emojis.images,
            stacked: true,
            lines: 4,
            note: options.urlVariables?.length
              ? `-# Besides links, you can use ${options.urlVariables.map((v) => `\`${v}\``).join(' ')}`
              : undefined,
            display: (e) =>
              parts([
                ['Author Icon', e.authorIcon],
                ['Footer Icon', e.footerIcon],
                ['Thumbnail', e.thumbnail],
                ['Image', e.image],
              ]),
          },
        ),
        ...(options.container
          ? [
              f.divider('switches'),
              f.toggle('useContainer', 'Use New Layout', { emoji: emojis.media, hint: options.container.hint }),
            ]
          : []),
        f.divider('look'),
        f.colorSelect('color', 'Color', { emoji: emojis.palette }),
      ],
    });

    return {
      routes: [...form.routes, ...reset.routes, ...(preview ? [preview] : [])],
      item: (values, _ctx, arg, disabled) =>
        field({
          label,
          emoji: options.emoji ?? emojis.pencil,
          stem: options.stacked ?? true,
          value: isEmbedEmpty(shown(values)) ? '*Empty*' : onOff(true),
          hint: options.hint,
          button: openButton(form.page, arg, { disabled }),
        }),
    };
  });
}
