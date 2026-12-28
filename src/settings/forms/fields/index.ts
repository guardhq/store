import { checksField, ChecksOptions, choiceField, ChoiceOptions, colorInputField, ColorOptions, durationField, DurationOptions, emojiInputField, EmojiOptions, listField, ListOptions, modalField, ModalFieldOptions, numberField, NumberOptions, roleInputField, roleListInputField, RoleListOptions, RoleOptions, textInputField, TextOptions } from './inputs';
import { ChannelOptions, channelPickField, colorSelectField, dropdownField, DropdownOptions, IdKind, idListField, IdListOptions, idsDropdownField, IdsDropdownOptions, idToggleField, IdToggleOptions, multiDropdownField, MultiDropdownOptions } from './menus';
import { buttonField, ButtonOptions, downloadField, groupField, GroupOptions, GroupPageFactory, linkField, LinkOptions, selectMenuField, SelectOptions, toggleField, ToggleOptions, uploadField, UploadOptions } from './buttons';
import type { BooleanKey, BoundField, ChangeOptions, FieldDef, FieldOptions, InputFieldDef, ListKey, NumberKey, PingOptions, TextKey } from '../types';
import { ButtonKey, buttonLookField, ButtonLookOptions, EmbedEditorOptions, embedField, EmbedKey } from '../nested';
import type { Page, PanelContext, RenderContext, Route } from '../../panel';
import { Choice, defineField, SaveValues } from './shared';
import { divider, text, ViewItem } from '../../view';
import type { ChannelType } from 'discord.js';


export { activeInputs, requireBotPermissions } from './shared';
export type { GroupPageFactory } from './buttons';

type Awaitable<V> = V | Promise<V>;

/** The kinds of settings a form can have, as `f` in `fields: (f) => [...]` */
export function fieldBuilder<T>(groupPage: GroupPageFactory) {
  return {
    /** An on/off switch */
    toggle: (key: BooleanKey<T>, label: string, options: ToggleOptions<T> = {}) => toggleField<T>(key, label, options),

    // Settings typed or picked in a modal. `multi` puts several of these in one modal
    number: (key: NumberKey<T>, label: string, options: NumberOptions<T>) => numberField<T>(key, label, options),
    duration: (key: NumberKey<T>, label: string, options: DurationOptions<T>) => durationField<T>(key, label, options),
    text: (key: TextKey<T>, label: string, options: TextOptions<T>) => textInputField<T>(key, label, options),
    emoji: (key: TextKey<T>, label: string, options: EmojiOptions<T> = {}) => emojiInputField<T>(key, label, options),
    color: (key: TextKey<T>, label: string, options: ColorOptions<T> = {}) => colorInputField<T>(key, label, options),
    list: (key: ListKey<T>, label: string, options: ListOptions<T>) => listField<T>(key, label, options),
    choice: <K extends keyof T & string>(
      key: K,
      label: string,
      choices: readonly Choice<T[K]>[],
      options: ChoiceOptions<T, T[K]> = {},
    ) => choiceField<T, K>(key, label, choices, options),
    checks: (key: ListKey<T>, label: string, choices: readonly Choice<string>[], options: ChecksOptions<T> = {}) =>
      checksField<T>(key, label, choices, options),
    role: (key: TextKey<T>, label: string, options: RoleOptions<T> = {}) => roleInputField<T>(key, label, options),
    roleList: (key: ListKey<T>, label: string, options: RoleListOptions<T>) =>
      roleListInputField<T>(key, label, options),
    multi: (key: string, label: string, inputs: readonly InputFieldDef<T>[], options: ModalFieldOptions<T>) =>
      modalField<T>(key, label, inputs, options),

    buttonLook: <K extends ButtonKey<T>>(key: K, label: string, options: ButtonLookOptions<T, T[K]> = {}) =>
      buttonLookField<T, K>(key, label, options),

    // Settings with a page of their own
    embed: (key: EmbedKey<T>, label: string, options: EmbedEditorOptions<T> = {}) => embedField<T>(key, label, options),
    channel: (key: TextKey<T>, label: string, options: ChannelOptions<T>) => channelPickField<T>(key, label, options),
    roles: (key: ListKey<T>, label: string, options: IdListOptions<T> & PingOptions = {}) =>
      idListField<T>('role', key, label, options),
    channels: (key: ListKey<T>, label: string, options: IdListOptions<T> & { types?: ChannelType[] } = {}) =>
      idListField<T>('channel', key, label, options),
    users: (key: ListKey<T>, label: string, options: IdListOptions<T> = {}) =>
      idListField<T>('user', key, label, options),
    group: (key: string, label: string, fields: readonly FieldDef<T>[], options: GroupOptions<T> = {}) =>
      groupField<T>(groupPage, key, label, fields, options),
    link: (
      key: string,
      label: string,
      target: (values: T) => Pick<Page, 'customId'>,
      options: LinkOptions<T> = {},
    ) => linkField<T>(key, label, target, options),

    // Menus right on the page
    dropdown: <K extends keyof T & string>(
      key: K,
      label: string,
      choices: readonly Choice<T[K]>[] | ((values: T) => readonly Choice<T[K]>[]),
      options: DropdownOptions<T, T[K]> = {},
    ) => dropdownField<T, K>(key, label, choices, options),
    multiDropdown: (
      key: ListKey<T>,
      label: string,
      choices: readonly Choice<string>[],
      options: MultiDropdownOptions<T> = {},
    ) => multiDropdownField<T>(key, label, choices, options),
    channelsDropdown: (key: ListKey<T>, label: string, options: IdsDropdownOptions<T> & { types: ChannelType[] }) =>
      idsDropdownField<T>('channel', key, label, options),
    rolesDropdown: (key: ListKey<T>, label: string, options: IdsDropdownOptions<T> & PingOptions) =>
      idsDropdownField<T>('role', key, label, options),
    idToggle: (kind: IdKind, key: ListKey<T>, label: string, options: IdToggleOptions<T>) =>
      idToggleField<T>(kind, key, label, options),
    colorSelect: (key: TextKey<T>, label: string, options: FieldOptions<T> & ChangeOptions<T, string | null> = {}) =>
      colorSelectField<T>(key, label, options),
    select: (key: string, options: SelectOptions<T>) => selectMenuField<T>(key, options),

    // Buttons that run the bot's own code
    button: (
      key: string,
      label: string,
      run: (ctx: PanelContext, values: T, save: SaveValues<T>) => unknown,
      options: ButtonOptions<T> = {},
    ) => buttonField<T>(key, label, run, options),
    upload: (key: string, label: string, options: UploadOptions<T>) => uploadField<T>(key, label, options),
    download: (
      key: string,
      label: string,
      file: (values: T, ctx: RenderContext) => { name: string; content: string },
      options: FieldOptions<T> & { button?: string } = {},
    ) => downloadField<T>(key, label, file, options),

    // Parts that only show something
    divider: (key: string, options: FieldOptions<T> = {}): FieldDef<T> =>
      defineField<T>(key, key, options, () => ({ routes: [], item: () => divider() })),
    note: (
      key: string,
      content: string | ((values: T, ctx: RenderContext) => Awaitable<string | null>),
      options: FieldOptions<T> = {},
    ): FieldDef<T> =>
      defineField<T>(key, key, options, () => ({
        routes: [],
        item: async (values, ctx) => {
          const value = typeof content === 'function' ? await content(values, ctx) : content;
          return value ? text(value) : null;
        },
      })),
    custom: (
      key: string,
      render: (values: T, ctx: RenderContext, arg: string) => Awaitable<ViewItem | null>,
      routes: Route[] = [],
      /** When its routes may run; checked on the server, since a disabled button can still be replayed */
      usable?: (values: T, ctx: RenderContext) => boolean,
    ): FieldDef<T> => ({ key, label: key, bind: (): BoundField<T> => ({ key, routes, item: render, usable }) }),
  };
}

export type FieldBuilder<T> = ReturnType<typeof fieldBuilder<T>>;
