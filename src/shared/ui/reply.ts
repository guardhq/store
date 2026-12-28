import { MessageFlags, type RepliableInteraction } from 'discord.js';
import { uiEmojis } from '../../emojis/EmojiStore';
import { truncate } from '../utils/strings';


export const successText = (message: string) => `${uiEmojis().spaced.checkGreenPlain}${message}`;
export const errorText = (message: string) => `${uiEmojis().spaced.crossRedPlain}${message}`;
export const warnText = (message: string) => `${uiEmojis().spaced.clearExclam}${message}`;

export async function replyError(interaction: RepliableInteraction, message: string) {
  const payload = {
    content: truncate(errorText(message), 2000),
    embeds: [],
    components: [],
    allowedMentions: { parse: [] },
  };
  const { deferred, replied, ephemeral } = interaction;
  try {
    if (deferred && !replied && ephemeral) return void (await interaction.editReply(payload));
    // Only `false` is a public "thinking…". After deferUpdate it's null, and deleting would remove the panel itself
    if (deferred && !replied && ephemeral === false) await interaction.deleteReply().catch(() => null);
    const hidden = { ...payload, flags: MessageFlags.Ephemeral } as const;
    await (deferred || replied ? interaction.followUp(hidden) : interaction.reply(hidden));
  } catch {
    return;
  }
}
