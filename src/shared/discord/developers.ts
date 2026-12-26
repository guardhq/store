import { AttachmentBuilder, ButtonStyle, Client, Collection, ComponentType, EmbedBuilder, LabelBuilder, Message, MessageFlags, ModalBuilder, Routes, TextInputStyle } from 'discord.js';
import { chunkString, codeblock, escapeRegex, isSnowflake, randomId } from '../utils';
import { MessageCommand, type ModuleName } from '@guardhq/framework';
import { uiEmojis } from '../../emojis/EmojiStore';
import { brand, colorNumber } from '../brand';
import { timingSafeEqual } from 'node:crypto';
import type { Logger } from '../logger';
import { button, row } from '../ui';
import util from 'node:util';


type Secret = string | null | undefined;

export type DeveloperEmojis = Readonly<
  Record<'back' | 'binRed' | 'broom' | 'checkGreen' | 'first' | 'last' | 'message' | 'next', string>
>;

export interface DeveloperCommandOptions {
  isDevelopment: boolean;
  emojis: DeveloperEmojis;
  logger: Logger;
}

export interface EvalOptions {
  accessCode?: string | null;
  secrets?: readonly Secret[];
}

const PAGE_SIZE = 1000;
const MAX_FIELD = 1024;

export function evalCommand(options: DeveloperCommandOptions & EvalOptions) {
  const { emojis } = options;
  return MessageCommand({
    name: 'eval',
    description: 'Run JavaScript code',
    usage: 'eval [code] [--async] [--silent] [--str] [--send] [--depth=N]',
    aliases: ['evaluate'],
    devOnly: true,

    async execute(client, message, args) {
      if (!message.isDeveloper()) return;
      if (!options.isDevelopment && !options.accessCode) {
        return message.reply(`${uiEmojis().spaced.crossRedPlain}Eval is off. Set \`EVAL_CODE\` to use it outside development.`);
      }

      let code = args.join(' ').trim();
      let reply: Message | null = null;

      if (!code || !options.isDevelopment) {
        const nonce = randomId(6);
        reply = await message.reply({
          components: [
            row(button(`eval:${nonce}:open`, `Enter ${code ? 'Access Code' : 'Code'}`, { style: ButtonStyle.Primary })),
          ],
        });
        const click = await reply
          .awaitMessageComponent({
            componentType: ComponentType.Button,
            filter: (i) => i.user.id === message.author.id,
            time: 60_000,
          })
          .catch(() => null);
        if (!click) return reply.edit({ content: `${uiEmojis().spaced.crossRedPlain}Cancelled.`, components: [] });

        const modal = new ModalBuilder().setTitle('Evaluate').setCustomId(`eval:${nonce}:modal`);
        if (!options.isDevelopment)
          modal.addLabelComponents(
            new LabelBuilder()
              .setLabel('Access Code')
              .setTextInputComponent((i) => i.setCustomId('accessCode').setStyle(TextInputStyle.Short).setRequired(true)),
          );
        if (!code)
          modal.addLabelComponents(
            new LabelBuilder()
              .setLabel('Code')
              .setTextInputComponent((i) => i.setCustomId('code').setStyle(TextInputStyle.Paragraph).setRequired(true)),
          );
        await click.showModal(modal);

        const submitted = await click
          .awaitModalSubmit({
            filter: (i) => i.user.id === message.author.id && i.customId === `eval:${nonce}:modal`,
            time: 5 * 60_000,
          })
          .catch(() => null);
        if (!submitted) return reply.edit({ content: `${uiEmojis().spaced.crossRedPlain}Cancelled.`, components: [] });
        await submitted.deferUpdate();

        if (!options.isDevelopment && !matchesAccessCode(options.accessCode, submitted.fields.getTextInputValue('accessCode'))) {
          return reply.edit({ content: `${uiEmojis().spaced.crossRedPlain}Wrong access code.`, components: [] });
        }
        if (!code) code = submitted.fields.getTextInputValue('code');
      }

      const result = await evaluate(client, message, code, options.secrets ?? []);
      if (result.silent) {
        const done = { content: `${uiEmojis().spaced.checkGreenPlain}Done.`, embeds: [], components: [] };
        return reply ? reply.edit(done) : message.reply(done);
      }
      await showResult(message, reply, result, emojis);
    },
  });
}

interface EvalResult {
  code: string;
  output: string;
  type: string;
  error: boolean;
  silent: boolean;
  durationMs: number;
}

async function evaluate(
  client: Client,
  message: Message,
  input: string,
  secrets: readonly Secret[],
): Promise<EvalResult> {
  let code = input;
  const depthMatch = /--depth=(\d{1,2})/.exec(code);
  const silent = code.includes('--silent');
  code = code.replace(/--silent|--depth=\d{1,2}/g, '').trim();
  if (code.includes('--str')) code = `(${code.replace('--str', '').trim()}).toString()`;
  if (code.includes('--send')) code = `message.channel.send(${code.replace('--send', '').trim()})`;
  if (code.includes('--async')) code = `(async () => {\n${code.replace('--async', '').trim()}\n})()`;

  void client;
  void message;
  const started = performance.now();
  let value: unknown;
  let error = false;
  try {
    value = await eval(code);
  } catch (thrown) {
    value = thrown;
    error = true;
  }

  const type =
    value === null
      ? 'null'
      : typeof value === 'object'
        ? (value.constructor?.name ?? 'object')
        : typeof value === 'function'
          ? `Function(${value.length})`
          : typeof value;
  const output = typeof value === 'string' ? value : util.inspect(value, { depth: Number(depthMatch?.[1] ?? 1) });
  return { code, output: redactSecrets(output, secrets), type, error, silent, durationMs: performance.now() - started };
}

async function showResult(message: Message, reply: Message | null, result: EvalResult, emojis: DeveloperEmojis) {
  const pages = chunkString(result.output, PAGE_SIZE);
  if (!pages.length) pages.push('');
  const nonce = randomId(6);
  let page = 0;
  let hidden = false;

  const render = (closed = false) => {
    const embed = new EmbedBuilder()
      .setTitle('Evaluation Result')
      .setColor(colorNumber(result.error ? brand().negative : brand().positive))
      .addFields(
        {
          name: '📥\u2000Input',
          value: codeblock(hidden ? 'Hidden by the author.' : result.code, 'js', MAX_FIELD),
        },
        {
          name: `📤\u2000Output\u2000${page + 1}/${pages.length}`,
          value: codeblock(hidden ? 'Hidden by the author.' : pages[page]!, 'js', MAX_FIELD),
        },
        { name: '📫\u2000Type', value: codeblock(result.type, 'ts', MAX_FIELD), inline: true },
        { name: '⏰\u2000Time', value: codeblock(`${result.durationMs.toFixed(2)}ms`), inline: true },
      );
    const id = (action: string) => `eval:${nonce}:${action}`;
    const components =
      closed || hidden
        ? [row(button(id('delete'), 'Delete', { emoji: emojis.binRed, style: ButtonStyle.Danger }))]
        : [
            ...(pages.length > 1
              ? [
                  row(
                    button(id('first'), 'First', { emoji: emojis.first, style: ButtonStyle.Secondary }),
                    button(id('back'), 'Back', { emoji: emojis.back, style: ButtonStyle.Secondary }),
                    button(id('next'), 'Next', { emoji: emojis.next, style: ButtonStyle.Secondary }),
                    button(id('last'), 'Last', { emoji: emojis.last, style: ButtonStyle.Secondary }),
                  ),
                ]
              : []),
            row(
              button(id('export'), 'Export', { emoji: emojis.message, style: ButtonStyle.Secondary }),
              button(id('hide'), 'Hide', { emoji: emojis.broom, style: ButtonStyle.Secondary }),
              button(id('delete'), 'Delete', { emoji: emojis.binRed, style: ButtonStyle.Danger }),
            ),
          ];
    return { content: '', embeds: [embed], components };
  };

  const shown = reply ? await reply.edit(render()) : await message.reply(render());
  const collector = shown.createMessageComponentCollector({
    componentType: ComponentType.Button,
    filter: (i) => i.customId.startsWith(`eval:${nonce}:`),
    idle: 5 * 60_000,
  });

  collector.on('collect', (i) =>
    void (async () => {
      if (i.user.id !== message.author.id)
        return i.reply({
          content: `${uiEmojis().spaced.crossRedPlain}Only the author can use these buttons.`,
          flags: MessageFlags.Ephemeral,
        });
      const action = i.customId.split(':')[2];
      if (action === 'export')
        return i.reply({
          files: [new AttachmentBuilder(Buffer.from(result.output), { name: 'result.txt' })],
          flags: MessageFlags.Ephemeral,
        });
      if (action === 'delete') {
        collector.stop();
        return shown.delete().catch(() => null);
      }
      if (action === 'hide') hidden = true;
      if (action === 'first') page = 0;
      if (action === 'back') page = (page - 1 + pages.length) % pages.length;
      if (action === 'next') page = (page + 1) % pages.length;
      if (action === 'last') page = pages.length - 1;
      await i.update(render());
    })().catch(() => null),
  );
  collector.on('end', (_, reason) => {
    if (reason === 'idle') shown.edit(render(true)).catch(() => null);
  });
}

function matchesAccessCode(accessCode: string | null | undefined, input: string): boolean {
  const expected = Buffer.from(accessCode ?? '');
  const given = Buffer.from(input);
  return expected.length > 0 && expected.length === given.length && timingSafeEqual(expected, given);
}

function redactSecrets(output: string, secrets: readonly Secret[]): string {
  // Longest first, so a secret that starts with another one is hidden whole
  const values = secrets
    .filter((secret): secret is string => !!secret && secret.length > 4)
    .sort((a, b) => b.length - a.length);
  if (!values.length) return output;
  return output.replace(new RegExp(values.map(escapeRegex).join('|'), 'g'), '[REDACTED]');
}

export function publishCommand(options: DeveloperCommandOptions & { devGuildIds: readonly string[] }) {
  const { emojis, logger } = options;
  return MessageCommand({
    name: 'publish',
    description: 'Publish or clear the slash commands',
    usage: 'publish <guild|global> [clear|json] [guildId]',
    devOnly: true,

    async execute(client, message, args) {
      if (!message.isDeveloper()) return;

      const scope = args[0]?.toLowerCase();
      if (scope !== 'guild' && scope !== 'global') {
        return message.reply(
          `${uiEmojis().spaced.crossRedPlain}**Usage:** \`${client.prefix}publish <guild|global> [clear|json] [guildId]\``,
        );
      }
      const guildId = scope === 'guild' ? args.slice(1).find((arg) => isSnowflake(arg)) : undefined;
      if (args[1]?.toLowerCase() === 'json') {
        const ids = scope === 'global' ? [null] : guildId ? [guildId] : [...options.devGuildIds].slice(0, 10);
        if (!ids.length) return message.reply(`${uiEmojis().spaced.crossRedPlain}Give a guild id: \`DEV_GUILD_IDS\` is empty.`);
        try {
          const files = await Promise.all(
            ids.map(async (id) => {
              const route = id
                ? Routes.applicationGuildCommands(client.application.id, id)
                : Routes.applicationCommands(client.application.id);
              const json = JSON.stringify(await client.rest.get(route), null, 2);
              return new AttachmentBuilder(Buffer.from(json), { name: `commands-${id ?? 'global'}.json` });
            }),
          );
          return await message.reply({ files });
        } catch (error) {
          logger.error('Failed to fetch the published commands.', error);
          return message.reply(`${uiEmojis().spaced.crossRedPlain}Couldn't fetch the published commands. Check the logs.`);
        }
      }

      const clear = args[1]?.toLowerCase() === 'clear';
      if (scope === 'guild' && !guildId && !options.devGuildIds.length) {
        return message.reply(`${uiEmojis().spaced.crossRedPlain}Give a guild id: \`DEV_GUILD_IDS\` is empty.`);
      }
      const target =
        scope === 'global'
          ? 'the **global** commands'
          : guildId
            ? `the commands of guild \`${guildId}\``
            : 'the commands of the **development guilds**';

      const nonce = randomId(6);
      const confirm = await message.reply({
        content: `**${clear ? 'Clear' : 'Publish'}** ${target}?`,
        components: [
          row(
            button(`publish:${nonce}`, clear ? 'Clear' : 'Publish', {
              emoji: clear ? emojis.binRed : emojis.checkGreen,
              style: clear ? ButtonStyle.Danger : ButtonStyle.Success,
            }),
          ),
        ],
      });
      const click = await confirm
        .awaitMessageComponent({
          componentType: ComponentType.Button,
          filter: (i) => i.user.id === message.author.id,
          time: 60_000,
        })
        .catch(() => null);
      if (!click) return confirm.edit({ content: `${uiEmojis().spaced.crossRedPlain}Cancelled.`, components: [] });
      await click.deferUpdate();

      const commands = clear ? new Collection<string, never>() : undefined;
      try {
        if (scope === 'global') await client.commandsModule.publishGlobal(commands);
        else if (guildId) await client.commandsModule.publishGuild(guildId, commands);
        else await client.commandsModule.publishGuilds([...options.devGuildIds], commands);
      } catch (error) {
        logger.error(`Failed to ${clear ? 'clear' : 'publish'} ${target}.`, error);
        return confirm.edit({
          content: `${uiEmojis().spaced.crossRedPlain}Couldn't ${clear ? 'clear' : 'publish'} ${target}. Check the logs.`,
          components: [],
        });
      }
      await confirm.edit({
        content: `${uiEmojis().spaced.checkGreenPlain}${clear ? 'Cleared' : 'Published'} ${target}.`,
        components: [],
      });
    },
  });
}

const MODULES: ModuleName[] = ['commands', 'components', 'listeners', 'autocompleters'];

export function reloadCommand(options: DeveloperCommandOptions) {
  const { logger } = options;
  return MessageCommand({
    name: 'reload',
    description: 'Reload a command, component or listener',
    usage: 'reload <command> | reload <commands|components|listeners|autocompleters> <id>',
    aliases: ['r'],
    devOnly: true,

    async execute(client, message, args) {
      if (!message.isDeveloper() || !options.isDevelopment) return;
      const [first, id] = args;
      if (!first) {
        return message.reply(
          `${uiEmojis().spaced.crossRedPlain}**Usage:** \`${client.prefix}reload <command>\` or ` +
            `\`${client.prefix}reload <commands|components|listeners|autocompleters> <id>\``,
        );
      }

      let module: ModuleName, target: string, label: string;
      if (id && MODULES.includes(first as ModuleName)) {
        module = first as ModuleName;
        target = label = id;
      } else {
        const name = first.toLowerCase();
        const command =
          client.commands.find((c) => c.name === name) ?? client.commands.get(client.aliases.get(name) ?? '');
        if (!command) return message.reply(`${uiEmojis().spaced.crossRedPlain}There's no command called \`${name}\`.`);
        module = 'commands';
        target = command.id;
        label = command.name;
      }

      try {
        await client.broadcastReload(module, target);
        await message.reply(`${uiEmojis().spaced.checkGreenPlain}Reloaded \`${label}\`.`);
      } catch (error) {
        logger.error(`Failed to reload "${label}".`, error);
        await message.reply(`${uiEmojis().spaced.crossRedPlain}Couldn't reload \`${label}\`. Check the logs.`);
      }
    },
  });
}
