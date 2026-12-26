import type { ButtonBuilder, LabelBuilder, ModalSubmitInteraction } from 'discord.js';
import type { Page, PanelContext, RenderContext, Route } from '../panel';
import type { ViewItem } from '../view';


export interface FormStore<T> {
  load(ctx: RenderContext, arg: string): Promise<T>;
  save(ctx: PanelContext, arg: string, change: (current: T) => Partial<T> | Promise<Partial<T>>): Promise<T>;
}

export type KeysOfType<T, V> = { [K in keyof T]-?: T[K] extends V ? K : never }[keyof T] & string;

export type BooleanKey<T> = KeysOfType<T, boolean>;
export type NumberKey<T> = KeysOfType<T, number | null>;
export type TextKey<T> = KeysOfType<T, string | null>;
export type ListKey<T> = KeysOfType<T, string[]>;

export interface FieldOptions<T> {
  placement?: 'header';
  stacked?: boolean;
  unlocked?: boolean;
  hint?: string | ((values: T) => string | null | undefined);
  emoji?: string;
  when?: (values: T, ctx: RenderContext) => boolean;
  disabled?: (values: T, ctx: RenderContext) => boolean;
  afterChange?: (values: T, ctx: PanelContext) => unknown;
  leaveAfter?: boolean;
}

export type InputOptions<T> = FieldOptions<T> & {
  button?: string;
  note?: string;
  lines?: number;
};

export interface ChangeOptions<T, V> {
  validate?: (value: V, ctx: PanelContext, current: T) => void | Promise<void>;
  onChange?: (value: V, current: T) => Partial<T>;
}

export interface PingOptions {
  pingable?: boolean;
}

/** Connects a switch to its channel, wherever in the form the two are. Both maps go by the channel's key */
export interface ChannelLinks<T> {
  readonly channelPages: Map<string, Page>;
  readonly enable: Map<string, (current: T, ctx: PanelContext) => Partial<T> | Promise<Partial<T>>>;
}

export interface FieldHost<T> {
  readonly prefix: string;
  readonly locked?: (values: T) => boolean;
  readonly store: FormStore<T>;
  readonly links: ChannelLinks<T>;
  readonly emoji?: string;
  page(): Page;
  parent?(): Page;
  path(arg: string): string[];
}

type Rendered<R> = R | null | Promise<R | null>;

export interface BoundField<T> {
  readonly key: string;
  item(values: T, ctx: RenderContext, arg: string): Rendered<ViewItem | readonly ViewItem[]>;
  readonly size?: number;
  header?(values: T, ctx: RenderContext, arg: string): Rendered<ButtonBuilder>;
  rowButton?(values: T, ctx: RenderContext, arg: string): ButtonBuilder | null;
  usable?(values: T, ctx: RenderContext): boolean;
  followsHeader?(): boolean;
  readonly routes: Route[];
}

export interface FieldDef<T> {
  readonly key: string;
  readonly label: string;
  bind(host: FieldHost<T>): BoundField<T>;
}

export interface InputSpec<T> {
  component(values: T, ctx: PanelContext): LabelBuilder;
  read(interaction: ModalSubmitInteraction<'cached'>, current: T, ctx: PanelContext): Partial<T> | Promise<Partial<T>>;
  display(values: T, ctx: RenderContext): string;
}

export interface InputFieldDef<T> extends FieldDef<T> {
  readonly input: InputSpec<T>;
  readonly inputOptions?: Pick<FieldOptions<T>, 'when' | 'disabled'>;
}
