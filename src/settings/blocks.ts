import { APISelectMenuOption, ChannelSelectMenuBuilder, ChannelType, LabelBuilder, ModalBuilder, ModalSubmitInteraction, RoleSelectMenuBuilder, TextDisplayBuilder, TextInputStyle, UserSelectMenuBuilder } from 'discord.js';
import { Action, defineAction, definePage, ModalContext, Page, PanelContext, RenderContext, Route } from './panel';
import { actionButton, itemRow, navButtons, text, view, withEmoji } from './view';
import { branch, childComponents, mentionList } from '../shared/ui';
import { capitalize, colorToHex, truncate } from '../shared/utils';
import { colorNumber } from '../shared/brand';
import { UserError } from '../shared/errors';
import { emojis } from './theme';


export function navigate(route: string, pages: readonly Page[]): Action {
  return defineAction(route, async (ctx) => {
    const [route, arg = ''] = (ctx.values[0] ?? '').split('|');
    const page = pages.find((p) => p.route === route);
    if (page) await ctx.show(page, arg);
  });
}

export function modalActions(
  route: string,
  options: {
    build: (ctx: PanelContext, arg: string) => ModalBuilder | Promise<ModalBuilder>;
    submit: (ctx: ModalContext, arg: string) => unknown;
  },
) {
  const submit = defineAction(`${route}.submit`, (ctx) => {
    if (!ctx.interaction.isModalSubmit()) return;
    return options.submit(ctx as ModalContext, ctx.arg);
  });
  const open = defineAction(
    `${route}.open`,
    async (ctx) => {
      const modal = await options.build(ctx, ctx.arg);
      await ctx.showModal(modal.setCustomId(submit.customId(ctx.arg)));
    },
    { defer: false },
  );
  return { open, submit, routes: [open, submit] as Route[] };
}

export function modal(title: string, ...labels: LabelBuilder[]) {
  return new ModalBuilder().setTitle(truncate(title, 45)).addLabelComponents(...labels);
}

export function withNote(builder: ModalBuilder, note: string | null | undefined) {
  if (note) builder.addTextDisplayComponents(new TextDisplayBuilder().setContent(truncate(note, 4000)));
  return builder;
}

export function confirmModal(title: string, lost: string, word: string) {
  const fits = lost.length <= 100 && !/<[@#]|\n/.test(lost);
  return withNote(new ModalBuilder().setTitle(truncate(title, 45)), fits ? null : lost).addLabelComponents(
    textField('confirm', `Type "${word}" to confirm`, {
      required: true,
      max: 10,
      placeholder: word,
      description: fits ? lost : undefined,
    }),
  );
}

export function assertConfirmed(interaction: ModalSubmitInteraction, word: string) {
  if (readText(interaction, 'confirm')?.toLowerCase() !== word) throw new UserError(`Type **${word}** to confirm.`);
}

export const confirmDelete = (title: string, lost: string) => confirmModal(title, lost, 'delete');
export const assertDeleteConfirmed = (interaction: ModalSubmitInteraction) => assertConfirmed(interaction, 'delete');

function label(text: string, description?: string) {
  const field = new LabelBuilder().setLabel(truncate(text, 45));
  if (description) field.setDescription(truncate(description, 100));
  return field;
}

export function textField(
  id: string,
  name: string,
  options: {
    value?: string | null;
    placeholder?: string;
    description?: string;
    paragraph?: boolean;
    required?: boolean;
    min?: number;
    max?: number;
  } = {},
) {
  return label(name, options.description).setTextInputComponent((input) => {
    input
      .setCustomId(id)
      .setStyle(options.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(options.required ?? false);
    if (options.value) input.setValue(options.value.slice(0, options.max ?? 4000));
    if (options.placeholder) input.setPlaceholder(truncate(options.placeholder, 100));
    if (options.min !== undefined) input.setMinLength(options.min);
    if (options.max !== undefined) input.setMaxLength(options.max);
    return input;
  });
}

export function selectField(
  id: string,
  name: string,
  selectOptions: APISelectMenuOption[],
  options: { description?: string; required?: boolean; min?: number; max?: number } = {},
) {
  return label(name, options.description).setStringSelectMenuComponent((select) => {
    select
      .setCustomId(id)
      .setPlaceholder('Pick one')
      .setOptions(selectOptions)
      .setRequired(options.required ?? true);
    if (options.min !== undefined) select.setMinValues(options.min);
    if (options.max !== undefined) select.setMaxValues(Math.min(options.max, selectOptions.length));
    return select;
  });
}

export function radioField(
  id: string,
  name: string,
  choices: { label: string; value: string; description?: string; default?: boolean }[],
  options: { description?: string; required?: boolean } = {},
) {
  return label(name, options.description).setRadioGroupComponent((group) =>
    group
      .setCustomId(id)
      .setRequired(options.required ?? true)
      .setOptions(
        choices.map((choice) => ({
          label: truncate(choice.label, 100),
          value: choice.value,
          ...(choice.description ? { description: truncate(choice.description, 100) } : {}),
          ...(choice.default ? { default: true } : {}),
        })),
      ),
  );
}

export function checkboxField(
  id: string,
  name: string,
  choices: { label: string; value: string; description?: string; default?: boolean }[],
  options: { description?: string; min?: number } = {},
) {
  return label(name, options.description).setCheckboxGroupComponent((group) =>
    group
      .setCustomId(id)
      .setMinValues(options.min ?? 0)
      .setMaxValues(choices.length)
      .setRequired((options.min ?? 0) > 0)
      .setOptions(
        choices.map((choice) => ({
          label: truncate(choice.label, 100),
          value: choice.value,
          ...(choice.description ? { description: truncate(choice.description, 100) } : {}),
          ...(choice.default ? { default: true } : {}),
        })),
      ),
  );
}

export function roleField(
  id: string,
  name: string,
  options: { value?: string | null; description?: string; required?: boolean } = {},
) {
  return label(name, options.description).setRoleSelectMenuComponent((select) =>
    select
      .setCustomId(id)
      .setPlaceholder('Pick a role')
      .setDefaultRoles(options.value ? [options.value] : [])
      .setRequired(options.required ?? false),
  );
}

export function rolesField(
  id: string,
  name: string,
  options: { values?: readonly string[]; description?: string; required?: boolean; min?: number; max?: number } = {},
) {
  return label(name, options.description).setRoleSelectMenuComponent((select) =>
    select
      .setCustomId(id)
      .setPlaceholder('Pick roles')
      .setDefaultRoles([...(options.values ?? [])])
      .setMinValues(options.min ?? (options.required ? 1 : 0))
      .setMaxValues(options.max ?? 25)
      .setRequired(options.required ?? false),
  );
}

export function channelField(
  id: string,
  name: string,
  types: ChannelType[],
  options: { value?: string | null; description?: string; required?: boolean } = {},
) {
  return label(name, options.description).setChannelSelectMenuComponent((select) => {
    select
      .setCustomId(id)
      .setPlaceholder('Pick a channel')
      .setDefaultChannels(options.value ? [options.value] : [])
      .setRequired(options.required ?? false);
    if (types.length) select.setChannelTypes(types);
    return select;
  });
}

export function fileField(id: string, name: string, options: { description?: string; required?: boolean } = {}) {
  return label(name, options.description).setFileUploadComponent((upload) =>
    upload
      .setCustomId(id)
      .setMinValues(1)
      .setMaxValues(1)
      .setRequired(options.required ?? true),
  );
}

export function colorField(
  id: string,
  name: string,
  options: { value?: string | null; description?: string; required?: boolean } = {},
) {
  return label(name, options.description).setColorPickerComponent((picker) => {
    picker.setCustomId(id).setRequired(options.required ?? false);
    if (options.value) picker.setDefaultColor(colorNumber(options.value));
    return picker;
  });
}

export function readText(interaction: ModalSubmitInteraction, id: string): string | null {
  if (!interaction.fields.fields.has(id)) return null;
  return interaction.fields.getTextInputValue(id).trim() || null;
}

export function readSelect(interaction: ModalSubmitInteraction, id: string): string | null {
  if (!interaction.fields.fields.has(id)) return null;
  return interaction.fields.getStringSelectValues(id)[0] ?? null;
}

export function readSelectValues(interaction: ModalSubmitInteraction, id: string): string[] {
  if (!interaction.fields.fields.has(id)) return [];
  return [...interaction.fields.getStringSelectValues(id)];
}

export function readRadio(interaction: ModalSubmitInteraction, id: string): string | null {
  if (!interaction.fields.fields.has(id)) return null;
  return interaction.fields.getRadioGroup(id) ?? null;
}

export function readCheckboxes(interaction: ModalSubmitInteraction, id: string): string[] {
  if (!interaction.fields.fields.has(id)) return [];
  return [...interaction.fields.getCheckboxGroup(id)];
}

/** Pass the saved color as `current`: Discord's picker drops transparency, so an unchanged color is kept as it was saved */
export function readColor(interaction: ModalSubmitInteraction, id: string, current?: string | null): string | null {
  if (!interaction.fields.fields.has(id)) return null;
  const color = interaction.fields.getPickedColor(id);
  if (color === null) return null;
  return current && colorNumber(current) === color ? current : colorToHex(color);
}

export function readRole(interaction: ModalSubmitInteraction<'cached'>, id: string) {
  if (!interaction.fields.fields.has(id)) return null;
  return interaction.fields.getSelectedRoles(id)?.first() ?? null;
}

export function readRoles(interaction: ModalSubmitInteraction<'cached'>, id: string) {
  if (!interaction.fields.fields.has(id)) return [];
  return [...(interaction.fields.getSelectedRoles(id)?.values() ?? [])];
}

export function readChannel(interaction: ModalSubmitInteraction<'cached'>, id: string) {
  if (!interaction.fields.fields.has(id)) return null;
  return interaction.fields.getSelectedChannels(id)?.first() ?? null;
}

const DOWNLOAD_TIMEOUT_MS = 5_000;

export async function readFileText(
  interaction: ModalSubmitInteraction,
  id: string,
  maxBytes: number,
): Promise<{ name: string; text: string; bytes: Buffer } | null> {
  if (!interaction.fields.fields.has(id)) return null;
  const file = interaction.fields.getUploadedFiles(id)?.first();
  if (!file) return null;
  if (file.size > maxBytes)
    throw new UserError(`That file is too big. Keep it under ${Math.floor(maxBytes / 1024)} KB.`);

  const response = await fetch(file.url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) }).catch(() => null);
  const body = response?.ok ? await response.arrayBuffer().catch(() => null) : null;
  if (!body) throw new UserError("I couldn't download that file. Try again.");
  const buffer = Buffer.from(body);
  if (buffer.byteLength > maxBytes)
    throw new UserError(`That file is too big. Keep it under ${Math.floor(maxBytes / 1024)} KB.`);
  return { name: file.name, text: buffer.toString('utf8'), bytes: buffer };
}

const MAX_SELECTED = 25;
export const ID_LIST_EMOJIS = {
  get role() {
    return emojis.role;
  },
  get channel() {
    return emojis.channel;
  },
  get user() {
    return emojis.member;
  },
};

export function existingIds(ctx: RenderContext, kind: 'role' | 'channel' | 'user', ids: readonly string[]) {
  return ids.filter((id) => {
    if (kind === 'role') return ctx.guild.roles.cache.has(id);
    return kind === 'channel' ? ctx.guild.channels.cache.has(id) : true;
  });
}

export function idsMenu(kind: 'role' | 'channel' | 'user', ids: readonly string[], types: readonly ChannelType[] = []) {
  if (kind === 'role') return new RoleSelectMenuBuilder().setDefaultRoles([...ids]);
  if (kind === 'user') return new UserSelectMenuBuilder().setDefaultUsers([...ids]);
  return new ChannelSelectMenuBuilder().setDefaultChannels([...ids]).setChannelTypes([...types]);
}

export function toggleIds(ids: readonly string[], picked: readonly string[]) {
  return [...ids.filter((id) => !picked.includes(id)), ...picked.filter((id) => !ids.includes(id))];
}

function shownDefaults(ctx: PanelContext): string[] | null {
  const { interaction } = ctx;
  if (!interaction.isAnySelectMenu()) return null;
  type Raw = { custom_id?: string; default_values?: { id: string }[] };
  const find = (components: readonly Raw[]): string[] | null => {
    for (const component of components) {
      if (component.custom_id === interaction.customId) return (component.default_values ?? []).map((v) => v.id);
      const inner = find(childComponents(component));
      if (inner) return inner;
    }
    return null;
  };
  return find(interaction.message.components.map((component) => component.toJSON() as Raw));
}

export function idListBlock(
  route: string,
  options: {
    kind: 'role' | 'channel' | 'user';
    path: (arg: string) => string[];
    description?: string;
    channelTypes?: ChannelType[];
    get: (ctx: RenderContext, arg: string) => Promise<string[]>;
    set: (ctx: PanelContext, arg: string, ids: string[]) => Promise<unknown>;
    back: Page;
    max?: number;
    validate?: (ids: string[], ctx: PanelContext) => void | Promise<void>;
    toggle?: boolean;
  },
) {
  const noun = `${options.kind}s`;
  const Noun = capitalize(noun);
  const existing = (ctx: RenderContext, ids: string[]) => existingIds(ctx, options.kind, ids);
  const max = options.max ?? 100;

  const page = definePage(route, async (ctx, arg) => {
    const ids = existing(ctx, await options.get(ctx, arg));
    const replace = !options.toggle && max <= MAX_SELECTED && ids.length <= max;
    const target = replace ? replaceAction : toggleAction;

    const select = idsMenu(options.kind, replace ? ids : [], options.channelTypes)
      .setCustomId(target.customId(arg))
      .setPlaceholder(replace ? `Pick the ${noun}` : `Pick a ${options.kind} to add or remove`)
      .setMinValues(replace ? 0 : 1)
      .setMaxValues(options.toggle ? 1 : Math.min(MAX_SELECTED, max));

    const title = options.path(arg).at(-1) ?? Noun;
    return view({
      path: options.path(arg),
      emoji: ID_LIST_EMOJIS[options.kind],
      description: replace
        ? `Pick the ${noun} from the menu. Unpick one to take it out.`
        : `Pick a ${options.kind} to add it, or pick a listed one to take it out.`,
      items: [
        text(
          [
            options.toggle
              ? withEmoji(ID_LIST_EMOJIS[options.kind], `**${title}**`)
              : `${withEmoji(ID_LIST_EMOJIS[options.kind], `**${title}**`)} · ${ids.length} of ${max}`,
            options.description ? `-# ${options.description.split('\n').join('\n-# ')}` : null,
            ids.length ? branch([mentionList(ids, options.kind, 40)]) : branch([`*No ${noun} yet*`]),
          ]
            .filter(Boolean)
            .join('\n'),
        ),
        itemRow(select),
        ids.length > 0 && itemRow(actionButton(clearAction, `Clear ${Noun}`, { arg, emoji: emojis.broom })),
      ],
      nav: navButtons({ page: options.back, arg }),
    });
  });

  const save = async (ctx: PanelContext, ids: string[]) => {
    const unique = [...new Set(ids)];
    if (unique.length > max) throw new UserError(`You can add up to ${max} ${noun}.`);
    await options.validate?.(unique, ctx);
    await options.set(ctx, ctx.arg, unique);
    await ctx.show(page, ctx.arg);
  };

  // Applies only what this admin changed since their menu was drawn, so another admin's edit in between stays
  const replaceAction = defineAction(`${route}.set`, async (ctx) => {
    const shown = shownDefaults(ctx);
    if (!shown) return save(ctx, ctx.values);
    const unpicked = new Set(shown.filter((id) => !ctx.values.includes(id)));
    const current = existing(ctx, await options.get(ctx, ctx.arg));
    await save(ctx, [...current.filter((id) => !unpicked.has(id)), ...ctx.values]);
  });
  const toggleAction = defineAction(`${route}.toggle`, async (ctx) => {
    if (!ctx.values.length) return;
    await save(ctx, toggleIds(existing(ctx, await options.get(ctx, ctx.arg)), ctx.values));
  });
  const clearAction = defineAction(`${route}.clear`, (ctx) => save(ctx, []));

  return { page, routes: [page, replaceAction, toggleAction, clearAction] as Route[] };
}
