import { acknowledge, isAnswered, notice, PanelContext, PanelInteraction, RenderContext } from './panel';
import { settingsRuntime } from './theme';
import type { Guild } from 'discord.js';


/** What a page is drawn with. It keeps what it loads, so ten fields of one page load its settings once */
export function renderContext(guild: Guild): RenderContext {
  const memos = new Map<string, Promise<unknown>>();
  const memo = <V>(key: string, load: () => Promise<V>) => {
    let value = memos.get(key) as Promise<V> | undefined;
    if (!value) {
      value = load();
      memos.set(key, value);
      value.catch(() => memos.delete(key));
    }
    return value;
  };
  return {
    guild,
    client: guild.client,
    settings: (feature) => memo(`settings:${feature}`, () => settingsRuntime(guild.client).settings.get(guild.id, feature)),
    memo,
    remember: (key, value) => void memos.set(key, Promise.resolve(value)),
    forget: (key) => void memos.delete(key),
  };
}

/** What an action runs with: the admin's press, pick or submit, and the ways to answer it */
export function panelContext(interaction: PanelInteraction, arg: string, values: string[]): PanelContext {
  const base = renderContext(interaction.guild);
  let answered = false;
  return {
    ...base,
    interaction,
    member: interaction.member,
    arg,
    values,
    async update(feature, change) {
      const saved = await settingsRuntime(interaction.client).settings.update(interaction.guildId, feature, change);
      base.remember(`settings:${feature}`, saved);
      return saved;
    },

    async show(page, pageArg = '') {
      const payload = await page.render(base, pageArg);
      if (isAnswered(interaction) || interaction.isModalSubmit()) {
        await acknowledge(interaction);
        await interaction.editReply(payload);
      } else await interaction.update(payload);
      answered = true;
    },

    async showModal(modal) {
      if (isAnswered(interaction) || interaction.isModalSubmit())
        throw new Error('A modal can only be the first response to a button or menu.');
      await interaction.showModal(modal);
      answered = true;
    },

    notice: (message, kind) => notice(interaction, message, kind),

    get answered() {
      return answered;
    },
  };
}
