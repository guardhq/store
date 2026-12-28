import { ContainerBuilder, MessageFlags, RepliableInteraction, TextDisplayBuilder } from 'discord.js';
import { settingsRuntime, settingsText, spaced } from './theme';
import type { ComponentIdleOptions } from '@guardhq/framework';
import { brand, colorNumber } from '../shared/brand';
import { isUserError } from '../shared/errors';
import { replyError } from '../shared/ui';


const IDLE_TIMEOUT_MS = 14 * 60_000;
const LATE_SUBMIT_MS = 60_000;

export function closedPanel() {
  const container = new ContainerBuilder()
    .setAccentColor(colorNumber(brand().positive))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`${spaced.checkGreen}${settingsText('closed')}`),
    );
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } } as const;
}

export async function closePanel(interaction: RepliableInteraction) {
  const closed = await interaction.editReply(closedPanel()).then(
    () => true,
    () => false,
  );
  if (closed || !interaction.isMessageComponent()) return;
  if (!interaction.message.flags.has(MessageFlags.Ephemeral))
    await interaction.message.edit(closedPanel()).catch(() => null);
}

export const settingsIdle: ComponentIdleOptions = {
  timeout: IDLE_TIMEOUT_MS,

  async onIdle(interaction: RepliableInteraction) {
    const fresh = Date.now() - interaction.createdTimestamp < LATE_SUBMIT_MS;
    if (fresh && interaction.isModalSubmit() && interaction.inCachedGuild()) {
      try {
        await settingsRuntime(interaction.client).router.handle(interaction);
        if (interaction.message)
          interaction.client.componentsModule.trackIdle(interaction.message.id, interaction, settingsIdle);
      } catch (error) {
        if (!isUserError(error))
          settingsRuntime(interaction.client).logger.error(
            'Failed to apply a settings modal submitted after the panel went idle.',
            error,
          );
        await replyError(
          interaction,
          isUserError(error) ? error.message : 'Something went wrong saving this. Try again.',
        );
      }
      return;
    }
    await closePanel(interaction);
  },
};
