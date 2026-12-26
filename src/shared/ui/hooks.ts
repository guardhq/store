import type { CommandInteraction, Message, RepliableInteraction } from 'discord.js';
import type { FrameworkHooks } from '@guardhq/framework';
import { formatPermissions } from '../utils/discord';
import { answerExpired } from '../discord/expired';
import { discordTimestamp } from '../utils/time';
import { isUserError } from '../errors';
import { replyError } from './reply';


async function tell(context: Message | CommandInteraction | RepliableInteraction, message: string) {
  if ('isRepliable' in context) {
    if (context.isRepliable()) await replyError(context, message);
    return;
  }
  await context.reply({ content: message, allowedMentions: { parse: [] } }).catch(() => null);
}

export const frameworkHooks: FrameworkHooks = {
  middleware: [
    async (context, command) => {
      if (!('isChatInputCommand' in context) || !('memberPermissions' in command) || !command.memberPermissions)
        return true;
      if (!context.memberPermissions) return true;
      const missing = context.memberPermissions.missing(command.memberPermissions);
      if (!missing.length) return true;
      await tell(context, `You need ${formatPermissions(missing)} to use this.`);
      return false;
    },
  ],

  async onExpired(interaction) {
    await answerExpired(interaction);
  },

  async onError(context, error) {
    await tell(context, isUserError(error) ? error.message : 'Something went wrong. Try again in a bit.');
  },

  async onCooldown(context, _command, expiresAt) {
    await tell(context, `Slow down! You can use this again ${discordTimestamp(expiresAt, 'R')}.`);
  },

  async onClientPermissions(context, _command, missing) {
    await tell(context, `I need ${formatPermissions(missing)} to run this.`);
  },
};
