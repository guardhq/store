import { Component, SlashCommand, StringOption } from '@guardhq/framework';
import { MessageFlags, PermissionsBitField } from 'discord.js';
import { settingsPanel, settingsPermission } from './theme';
import { assertPermissions } from '../shared/utils';
import { CUSTOM_ID_PREFIX } from './panel';
import { brand } from '../shared/brand';
import { settingsIdle } from './idle';


/** The `/settings` command */
export const settingsCommand = () =>
  SlashCommand({
    name: 'settings',
    description: 'Open the server settings',
    memberPermissions: settingsPermission(),
    commandScope: 'default',
    options: [
      new StringOption()
        .setName('visibility')
        .setDescription('Who can see the panel')
        .setRequired(false)
        .addChoices({ name: 'Only me (default)', value: 'hidden' }, { name: 'Everyone', value: 'public' }),
    ],

    async execute(client, interaction) {
      const needed = PermissionsBitField.resolve(settingsPermission());
      assertPermissions(interaction.member, needed, `change ${brand().name}'s settings`);
      const hidden = interaction.options.getString('visibility') !== 'public';
      await interaction.deferReply(hidden ? { flags: MessageFlags.Ephemeral } : {});

      const message = await interaction.editReply(await settingsPanel(client).open(interaction.guild));
      client.componentsModule.trackIdle(message.id, interaction, settingsIdle);
    },
  });

/** Handles every button, menu and modal of the panel */
export const settingsComponent = () =>
  Component({
    type: ['Button', 'SelectMenu', 'MenuActionItem', 'ModalSubmit'],
    customId: new RegExp(`^${CUSTOM_ID_PREFIX}:`),
    idle: settingsIdle,

    async execute(client, interaction) {
      await settingsPanel(client).router.handle(interaction);
    },
  });
