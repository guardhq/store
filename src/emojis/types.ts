export type EmojiStage = 'dev' | 'prod';
export type EmojiNames = Readonly<Record<string, string | readonly string[]>>;

export interface EmojiManifest {
  dev: { appId: string | null; emojis: Record<string, { id: string; animated: boolean }> };
  prod: { appId: string | null; emojis: Record<string, { id: string; animated: boolean }> };
  plain: string[];
}

export type UiEmojiKey =
  | 'checkGreen'
  | 'crossRed'
  | 'checkGreenPlain'
  | 'crossRedPlain'
  | 'clearExclam'
  | 'switchOnButton'
  | 'switchOffButton'
  | 'stem2'
  | 'stem3'
  | `number${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25}`;
