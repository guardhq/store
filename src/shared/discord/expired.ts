import type { ComponentInteraction } from '@guardhq/framework';
import { replyError } from '../ui/reply';


export const EXPIRED_MESSAGE = 'This expired. Run the command again.';

export async function answerExpired(interaction: ComponentInteraction, message = EXPIRED_MESSAGE): Promise<boolean> {
  if (interaction.deferred || interaction.replied) return false;
  await replyError(interaction, message);
  return true;
}
