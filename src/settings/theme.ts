import { type Client, PermissionFlagsBits, type PermissionResolvable } from 'discord.js';
import type { SettingsModule } from './SettingsModule';
import type { SettingsStore } from './SettingsStore';
import type { SettingsCategory } from './registry';
import type { RouteStore } from './RouteStore';
import type { Logger } from '../shared/logger';


export type SettingsEmojiKey =
  | 'add' | 'back' | 'binRed' | 'broom' | 'channel' | 'checkGreen' | 'crossRed' | 'crownYellow' | 'first'
  | 'folder' | 'forum' | 'home' | 'images' | 'last' | 'leaveRed' | 'media' | 'member' | 'next' | 'notes'
  | 'backpack' | 'palette' | 'pencil' | 'redo' | 'role' | 'shop' | 'voice' | 'wrench' | 'sparklesYellow'
  | 'colorBlue' | 'colorGreen' | 'colorRed' | 'colorOrange' | 'colorYellow' | 'colorPink' | 'colorPurple'
  | 'colorSeaGreen' | 'colorGray' | 'colorNone';

export interface CategoryInfo {
  name: string;
  emoji: string;
  description: string;
  /** The short description in the category menu */
  menu: string;
  /** Opens its only section straight away, without a page in between */
  direct?: boolean;
}

export interface SettingsRuntime {
  settings: Pick<SettingsStore, 'get' | 'update'>;
  router: RouteStore;
  logger: Logger;
}

export interface PresetColor {
  label: string;
  value: `#${string}`;
  emoji: string;
}

export interface SettingsTexts {
  outdated: string;
  closed: string;
}

export interface SettingsTheme {
  emojis: Readonly<Record<SettingsEmojiKey, string>>;
  spaced: Readonly<Record<SettingsEmojiKey, string>>;
  gap: (emoji: string) => string;
  /** The categories of the home page, in order */
  categories: Readonly<Record<SettingsCategory, CategoryInfo>>;
  /** Where the panel finds its stores, for a client that isn't a `BotClient` */
  runtime?: (client: Client) => SettingsRuntime;
  permission?: PermissionResolvable;
  colors?: () => readonly PresetColor[];
  texts?: Partial<SettingsTexts>;
}

const DEFAULT_TEXTS: SettingsTexts = {
  outdated: 'This panel is old. Run `/settings` again.',
  closed: 'Closed the settings. Every change was saved as you made it.',
};

let theme: SettingsTheme | null = null;

export function defineSettings(settings: SettingsTheme) {
  theme = settings;
}

function current(): SettingsTheme {
  if (!theme) throw new Error('Call defineSettings() before using the settings panel.');
  return theme;
}

// Read on use, so modules can import the panel helpers before the bot calls defineSettings
const lazy = (pick: (theme: SettingsTheme) => Readonly<Record<SettingsEmojiKey, string>>) =>
  new Proxy({} as Readonly<Record<SettingsEmojiKey, string>>, {
    get: (_, key) => pick(current())[key as SettingsEmojiKey],
    has: (_, key) => key in pick(current()),
    ownKeys: () => Reflect.ownKeys(pick(current())),
    getOwnPropertyDescriptor: (_, key) => {
      const descriptor = Reflect.getOwnPropertyDescriptor(pick(current()), key);
      return descriptor && { ...descriptor, configurable: true };
    },
  });

export const emojis = lazy((t) => t.emojis);
export const spaced = lazy((t) => t.spaced);
export const emojiGap = (emoji: string) => current().gap(emoji);
export const settingsCategories = () => Object.entries(current().categories) as [SettingsCategory, CategoryInfo][];
export const isDirectCategory = (category: SettingsCategory) =>
  settingsCategories().some(([name, { direct }]) => name === category && direct);

export const settingsPanel = (client: Client) =>
  (client as unknown as { modules: { settings: SettingsModule } }).modules.settings;

// Getters, so each is only read when the panel needs it
const botRuntime = (client: Client): SettingsRuntime => ({
  get settings() {
    return (client as unknown as { database: { settings: SettingsStore } }).database.settings;
  },
  get router() {
    return settingsPanel(client).router;
  },
  get logger() {
    return (client as unknown as { logger: Logger }).logger;
  },
});
export const settingsRuntime = (client: Client) => (current().runtime ?? botRuntime)(client);
export const settingsPermission = () => current().permission ?? PermissionFlagsBits.ManageGuild;
export const settingsText = (key: keyof SettingsTexts) => current().texts?.[key] ?? DEFAULT_TEXTS[key];

const defaultColors = (): PresetColor[] => [
  { label: 'Blue', value: '#5577FF', emoji: emojis.colorBlue },
  { label: 'Green', value: '#00E09A', emoji: emojis.colorGreen },
  { label: 'Red', value: '#FF3D67', emoji: emojis.colorRed },
  { label: 'Orange', value: '#FF6649', emoji: emojis.colorOrange },
  { label: 'Yellow', value: '#FEAB5F', emoji: emojis.colorYellow },
  { label: 'Pink', value: '#FF6189', emoji: emojis.colorPink },
  { label: 'Purple', value: '#826EFF', emoji: emojis.colorPurple },
  { label: 'Sea Green', value: '#1ABC9C', emoji: emojis.colorSeaGreen },
  { label: 'Grey', value: '#B2B7D2', emoji: emojis.colorGray },
  { label: 'Invisible', value: '#2B2D31', emoji: emojis.colorNone },
];

export function presetColors(brand: string): PresetColor[] {
  const value = brand.toUpperCase() as PresetColor['value'];
  const others = (current().colors ?? defaultColors)().filter((color) => color.value.toUpperCase() !== value);
  return [{ label: 'Brand Color', value, emoji: emojis.sparklesYellow }, ...others.slice(0, 23)];
}
