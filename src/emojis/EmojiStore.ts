import type { EmojiManifest, EmojiNames, EmojiStage, UiEmojiKey } from './types';
import type { Logger } from '../shared/logger';


type Rendered<N> = { readonly [K in keyof N]: string };

const TILE_GAP = ' ';

let registered: EmojiStore<Record<UiEmojiKey, string>> | null = null;

export class EmojiStore<N extends EmojiNames & Record<UiEmojiKey, string | readonly string[]>> {
  public readonly emojis: Rendered<N>;
  public readonly spaced: Rendered<N>;
  public readonly missing: string[];
  private readonly plain: ReadonlySet<string>;

  constructor(
    names: N,
    manifest: EmojiManifest,
    private readonly stage: EmojiStage,
  ) {
    const uploaded = manifest[stage].emojis;
    const render = (name: string) => {
      const emoji = uploaded[name];
      return emoji ? `<${emoji.animated ? 'a' : ''}:${name}:${emoji.id}>` : '❔';
    };

    this.plain = new Set(manifest.plain);
    this.emojis = Object.fromEntries(
      Object.entries(names).map(([key, value]) => [key, typeof value === 'string' ? render(value) : value.map(render).join('')]),
    ) as Rendered<N>;
    this.spaced = Object.fromEntries(
      Object.entries(this.emojis).map(([key, emoji]) => [key, `${emoji}${this.gap(emoji)}`]),
    ) as Rendered<N>;
    this.missing = [...new Set(Object.values(names).flat())].filter((name) => !uploaded[name]);
    registered = this as unknown as EmojiStore<Record<UiEmojiKey, string>>;
  }

  // Arrow functions, so bots can destructure the store
  readonly gap = (emoji: string) => (this.plain.has(/^<a?:(\w+):/.exec(emoji)?.[1] ?? '') ? ' ' : TILE_GAP);

  readonly warnMissing = (logger: Logger) => {
    if (!this.missing.length) return;
    logger.warn(
      logger.bYellow('[EMOJIS]'),
      `${this.missing.length} emojis aren't uploaded to this app yet, so they show as ❔. ` +
        `Run \`pnpm emojis sync ${this.stage}\`: ${this.missing.join(', ')}`,
    );
  };
}

export function uiEmojis() {
  if (!registered) throw new Error('Create the EmojiStore before using the UI helpers.');
  return registered;
}
