const { assertCanPostIn, assertCanSendPings, chunk, chunkString, codeblock, isDiscordError, isImageUrl, memberRoleIds, parseDuration, renderTemplate, titleCase, truncate, withTimeout } = require('../build/utils.cjs');
const { baseEnv, createConfig, defineBrand, UserError, isUniqueViolation, isUserError, csv, flag, orMissing, withStageDefaults, TimerStore } = require('../build/index.cjs');
const { branch, countComponents, errorText, frameworkHooks, onOff, replyError, rowNumber, storedButton } = require('../build/ui.cjs');
const { confirmDelete, defineAction, defineCollection, defineForm, definePage, defineSettings, readFileText, RouteStore, SettingsStore } = require('../build/settings.cjs');
const { answerExpired, evalCommand, EXPIRED_MESSAGE, markHandled, MessagePipeline, publishCommand, rotateStatus } = require('../build/discord.cjs');
const { EmojiStore } = require('../build/emojis.cjs');
const { JobStore } = require('../build/jobs.cjs');
const { shardOf } = require('@guardhq/framework');
const { Collection, ComponentType, MessageFlags, ModalSubmitFields } = require('discord.js');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');


const UI = ['checkGreen', 'crossRed', 'checkGreenPlain', 'crossRedPlain', 'clearExclam', 'switchOnButton', 'switchOffButton', 'stem2', 'stem3'];
const names = Object.fromEntries([...UI, ...Array.from({ length: 25 }, (_, i) => `number${i + 1}`)].map((key) => [key, key[0].toUpperCase() + key.slice(1)]));
names.pair = ['CheckGreen', 'CrossRed'];

const manifest = {
  dev: { appId: '1', emojis: { CheckGreen: { id: '10', animated: false }, CrossRedPlain: { id: '11', animated: true }, Stem3: { id: '12', animated: false } } },
  prod: { appId: null, emojis: {} },
  plain: ['CrossRedPlain'],
};

describe('EmojiStore', () => {
  const defined = new EmojiStore(names, manifest, 'dev');

  it('renders uploaded emojis, ❔ for missing ones, and joins lists', () => {
    assert.equal(defined.emojis.checkGreen, '<:CheckGreen:10>');
    assert.equal(defined.emojis.crossRedPlain, '<a:CrossRedPlain:11>');
    assert.equal(defined.emojis.crossRed, '❔');
    assert.equal(defined.emojis.pair, '<:CheckGreen:10>❔');
    assert.ok(defined.missing.includes('CrossRed') && !defined.missing.includes('CheckGreen'));
  });

  it('puts a space after plain emojis and a wide gap after tiles', () => {
    assert.equal(defined.spaced.crossRedPlain, '<a:CrossRedPlain:11> ');
    assert.equal(defined.spaced.checkGreen, '<:CheckGreen:10> ');
  });

  it('feeds the UI helpers in another entry point', () => {
    assert.equal(errorText('Nope'), '<a:CrossRedPlain:11> Nope');
    assert.equal(onOff(true), '**<:CheckGreen:10> On**');
    assert.equal(rowNumber(30), '`30` ');
    assert.equal(branch(['a']), '<:Stem3:12> a');
  });
});

describe('errors and env', () => {
  it('recognizes a UserError from any entry point', () => {
    const channel = { isThread: () => false, permissionsFor: () => ({ has: () => false }), toString: () => '#c' };
    const member = { guild: { channels: { cache: new Map([['1', channel]]) } } };
    assert.throws(() => assertCanPostIn(member, '1'), (error) => isUserError(error));
    assert.ok(!isUserError(new Error('x')));
    assert.ok(new UserError('x') instanceof Error);
  });

  it('parses lists and flags, and fills flags per stage', () => {
    assert.deepEqual(csv.parse(' 1, 2,,3 '), ['1', '2', '3']);
    assert.equal(flag.parse(undefined), undefined);
    assert.equal(flag.parse('false'), false);
    const dev = withStageDefaults({ NODE_ENV: 'development', CHALK_DEBUG: false });
    assert.deepEqual([dev.REDIS_CLEAR, dev.CHALK_DEBUG, dev.CHALK_TIMESTAMPS], [true, false, false]);
    const prod = withStageDefaults({ NODE_ENV: 'production' });
    assert.deepEqual([prod.REDIS_CLEAR, prod.CHALK_DEBUG, prod.CHALK_TIMESTAMPS], [false, false, true]);
  });
});

describe('guards on bad input', () => {
  it('refuses a chunk size below 1 instead of looping forever', () => {
    assert.throws(() => chunk([1, 2], 0), RangeError);
    assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]]);
  });

  it("doesn't let a stale canceller clear a newer timer with the same key", async () => {
    const timers = new TimerStore({ error() {} });
    let ran = '';
    const cancelA = timers.after(1, () => (ran += 'a'), 'k');
    await new Promise((resolve) => setTimeout(resolve, 10));
    timers.after(1, () => (ran += 'b'), 'k');
    cancelA();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(ran, 'ab');

    timers.after(1, () => (ran += 'c'), 'k');
    const cancelC = timers.after(1, () => {}, 'k');
    await new Promise((resolve) => setTimeout(resolve, 10));
    timers.after(1, () => (ran += 'd'), 'k');
    cancelC();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(ran, 'abcd');
  });
});

describe('text', () => {
  it('cuts without splitting an emoji or a mention', () => {
    assert.equal(truncate('ab😀cd', 4), 'ab…');
    assert.equal(truncate('hi <@123456789> there', 10), 'hi …');
    assert.equal(truncate('abcdef', 1), '…');
    assert.deepEqual(chunkString('abc😀de', 4), ['abc', '😀de']);
    assert.deepEqual(chunkString('abcdef', 4), ['abcd', 'ef']);
    assert.deepEqual(chunkString('😀', 1).length, 2);
    assert.equal(codeblock('ab😀cd', '', 11), '```\nab…```');
    assert.equal(codeblock('abcd', '', 11), '```\nabcd```');
  });

  it('stops variable values from pinging, but keeps mentions the bot made', () => {
    const rendered = renderTemplate('{a} {b} {c}', { a: '@everyone', b: 'x<@&1>', c: '<@1>, <@2>' });
    assert.equal(rendered, '@\u200beveryone x<@\u200b&1> <@1>, <@2>');
    assert.equal(renderTemplate('{role.mention}', { 'role.mention': '<@&1>' }), '<@&1>');
    assert.equal(renderTemplate('@everyone <@&1>', {}), '@everyone <@&1>', "the template's own pings stay");
  });

  it('stops a ping put together from the template and a value', () => {
    assert.equal(renderTemplate('{member.name}', { 'member.name': '<@&1>' }), '<@\u200b&1>', 'a nickname that is a role mention');
    assert.equal(renderTemplate('@{member.name}', { 'member.name': 'everyone' }), '@\u200beveryone');
    assert.equal(renderTemplate('@{if:everyone}', {}, { if: (text) => text }), '@\u200beveryone');
    const member = { id: '1', guild: { ownerId: '2', id: '3', roles: { everyone: { id: '3', mentionable: false } } }, permissions: { has: () => false } };
    assert.throws(() => assertCanSendPings(member, '@everyone_hi', 'Welcome'), UserError);
  });

  it("doesn't read names every object has as variables, blocks or time units", () => {
    assert.equal(renderTemplate('{constructor} {valueOf:x}', {}), '{constructor} {valueOf:x}');
    assert.equal(parseDuration('1 constructor'), null);
    assert.equal(parseDuration('1h 30m'), 5400);
  });

  it('title-cases accented words, and refuses links Discord would reject', () => {
    assert.equal(titleCase('élan VITAL'), 'Élan Vital');
    assert.equal(isImageUrl('https://[x'), false);
    assert.equal(isImageUrl('https://x.com/a.png'), true);
  });
});

describe('developer commands', () => {
  const emojis = new Proxy({}, { get: () => '✅' });
  const run = async (command, args, client = {}) => {
    const replies = [];
    const message = {
      author: { id: '1' },
      isDeveloper: () => true,
      reply: async (payload) => {
        replies.push(payload);
        return { createMessageComponentCollector: () => ({ on() {} }), awaitMessageComponent: async () => { throw new Error('time'); }, edit: async () => {} };
      },
    };
    await command.execute(client, message, args);
    return replies;
  };

  it('hides a whole secret, even when another one is its start', async () => {
    defineBrand({ name: 'Bot', accent: '#112233', embedColor: '#445566', positive: '#00ff00', negative: '#ff0000' });
    const command = evalCommand({ isDevelopment: true, emojis, logger: {}, secrets: ['secret', 'secret-and-more'] });
    const [{ embeds }] = await run(command, ["['secret-and-more', 'secret'].join()"]);
    assert.equal(embeds[0].toJSON().fields[1].value, '```js\n[REDACTED],[REDACTED]```');
  });

  it('publishes to the guild that was given, with or without an action before it', async () => {
    const command = publishCommand({ isDevelopment: true, emojis, logger: {}, devGuildIds: ['1'] });
    const id = '100000000000000000';
    for (const args of [['guild', id], ['guild', 'clear', id]]) assert.ok((await run(command, args))[0].content.includes(id));
    assert.ok((await run(command, ['guild']))[0].content.includes('development guilds'));
  });
});

describe('replyError', () => {
  const answer = async (ephemeral) => {
    const calls = [];
    const track = (name) => async () => void calls.push(name);
    const methods = { followUp: track('followUp'), deleteReply: track('deleteReply'), editReply: track('editReply'), reply: track('reply') };
    await replyError({ deferred: true, replied: false, ephemeral, ...methods }, 'Nope');
    return calls;
  };

  it('never deletes the message a button or modal was used on', async () => {
    assert.deepEqual(await answer(null), ['followUp'], 'after deferUpdate');
    assert.deepEqual(await answer(true), ['editReply'], 'after a private deferReply');
    assert.deepEqual(await answer(false), ['deleteReply', 'followUp'], 'after a public deferReply');
  });
});

describe('settings panel', () => {
  const tile = new Proxy({}, { get: () => '❔', has: () => true });
  const theme = { emojis: tile, spaced: tile, gap: () => ' ', categories: {} };
  const brand = { name: 'Bot', accent: '#112233', embedColor: '#445566', positive: '#00ff00', negative: '#ff0000' };
  const roles = new Map([['1', {}], ['2', {}], ['3', {}]]);
  const guild = { id: 'g', client: {}, roles: { cache: roles }, channels: { cache: new Map() } };
  const render = async (fields, values) => {
    const store = { load: async () => values, save: async (_ctx, _arg, change) => change(values) };
    const form = defineForm({ id: 't', store, path: () => ['Test'], back: () => null, fields });
    return { form, json: JSON.stringify(await new RouteStore().register(...form.routes).render(form.page, guild)) };
  };

  it('draws a menu that holds more saved roles than it allows, and one with no choices', async () => {
    defineBrand(brand);
    defineSettings({ ...theme, runtime: () => ({}) });
    const { json } = await render(
      (f) => [f.rolesDropdown('roles', 'Roles', { max: 2 }), f.dropdown('pick', 'Pick', [])],
      { roles: ['1', '2', '3'], pick: null },
    );
    assert.equal(json.match(/"type":"role"/g).length, 2);
    assert.ok(!json.includes('t.d.pick'));
  });

  it('uses the texts and permission a bot sets', async () => {
    defineBrand(brand);
    defineSettings({ ...theme, runtime: () => ({}), permission: 1n, texts: { outdated: 'Run /config again.' } });
    const interaction = { customId: 'cfg:gone:', member: { id: '1', guild: { ownerId: '2' }, permissions: { missing: (bits) => (bits === 1n ? [] : ['ManageGuild']) } } };
    await assert.rejects(new RouteStore().handle(interaction), /Run \/config again\./);
  });

  // Goes through RouteStore with discord.js's own form reader, so a field read as the wrong type fails here too
  const submit = async (fields, values, customId, component, extra) => {
    defineBrand(brand);
    defineSettings({ ...theme, runtime: () => ({}) });
    const store = {
      load: async () => ({ ...values }),
      save: async (_ctx, _arg, change) => Object.assign(values, await change({ ...values })),
    };
    const form = defineForm({ id: 't', store, path: () => ['Test'], back: () => null, fields });
    const answers = [];
    const interaction = {
      customId,
      guild,
      member: { id: '1', guild: { ownerId: '1' }, permissions: { missing: () => [] } },
      fields: new ModalSubmitFields(component ? [component].flat().map((input) => ({ type: ComponentType.Label, component: input })) : []),
      deferred: false,
      isAnySelectMenu: () => false,
      isModalSubmit: () => !!component,
      deferUpdate: async () => { interaction.deferred = true; },
      editReply: async (payload) => void answers.push(JSON.stringify(payload)),
      followUp: async (payload) => void answers.push(payload.content),
      showModal: async (modal) => { interaction.deferred = true; answers.push(modal.toJSON()); },
      ...extra,
    };
    await new RouteStore().register(form).handle(interaction);
    return answers;
  };

  it('saves a choice shown as a menu, and one shown as radio buttons', async () => {
    const choices = [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }];
    const values = { menu: 'a', radio: 'a' };
    const fields = (f) => [f.choice('menu', 'Menu', choices, { select: true }), f.choice('radio', 'Radio', choices)];
    await submit(fields, values, 'cfg:t.e.menu.submit:', { type: ComponentType.StringSelect, customId: 'menu', values: ['b'] });
    await submit(fields, values, 'cfg:t.e.radio.submit:', { type: ComponentType.RadioGroup, customId: 'radio', value: 'b' });
    assert.deepEqual(values, { menu: 'b', radio: 'b' });
  });

  it('picks colors with the color picker, and keeps the transparency of an unchanged one', async () => {
    const values = { color: '#FFFFFF0D' };
    const fields = (f) => [f.color('color', 'Color', { fallback: '#112233' })];
    const [modal] = await submit(fields, values, 'cfg:t.e.color.open:');
    assert.deepEqual(modal.components[0].component, { type: ComponentType.ColorPicker, custom_id: 'color', required: false, default: 0xffffff });

    const picked = (value) => submit(fields, values, 'cfg:t.e.color.submit:', { type: ComponentType.ColorPicker, customId: 'color', value });
    await picked(0xffffff);
    assert.equal(values.color, '#FFFFFF0D');
    await picked(0x00ff0a);
    assert.equal(values.color, '#00FF0A');
    await picked(null);
    assert.equal(values.color, '#112233');
  });

  it('edits a button in one modal, and only checks an emoji that changed', async () => {
    const client = { emojis: { cache: new Map([['100000000000000005', {}]]) } };
    const extra = { client, guild: { ...guild, client } };
    const values = { button: { label: 'Close', emoji: '<:gone:100000000000000004>', style: 4, other: 'kept' } };
    const fields = (f) => [f.buttonLook('button', 'Close Button')];
    const answer = (label, emoji, style) => [
      { type: ComponentType.TextInput, customId: 'label', value: label },
      { type: ComponentType.TextInput, customId: 'emoji', value: emoji },
      { type: ComponentType.StringSelect, customId: 'style', values: [style] },
    ];
    const save = (...parts) => submit(fields, values, 'cfg:t.om.button.submit:', answer(...parts), extra);

    const [modal] = await submit(fields, values, 'cfg:t.om.button.open:', undefined, extra);
    assert.deepEqual(modal.components.map((row) => row.label), ['Label', 'Emoji', 'Color']);
    await save('Done', '<:gone:100000000000000004>', '3');
    assert.deepEqual(values.button, { label: 'Done', emoji: '<:gone:100000000000000004>', style: 3, other: 'kept' });

    await assert.rejects(save('Done', 'hello', '3'), /isn't an emoji/);
    await assert.rejects(save('Done', '<:other:100000000000000006>', '3'), /I can't use/);
    assert.equal(values.button.emoji, '<:gone:100000000000000004>');
    await save('Done', '<:here:100000000000000005>', '3');
    assert.equal(values.button.emoji, '<:here:100000000000000005>');
    await save('Done', '', '3');
    assert.equal(values.button.emoji, null);
  });

  it('only lets a member add roles they may ping, and keeps the ones already saved', async () => {
    const role = (id, mentionable) => [id, { id, mentionable, guild: { id: 'g' }, toString: () => `<@&${id}>` }];
    const cache = new Map([role('1', false), role('2', false), role('3', true)]);
    const picker = (can) => ({
      isAnySelectMenu: () => true,
      member: { id: '1', guild: { ownerId: '9', roles: { cache } }, permissions: { missing: () => [], has: () => can } },
    });
    const values = { roles: ['1'] };
    const pick = (ids, pingable, can = false) =>
      submit((f) => [f.rolesDropdown('roles', 'Roles', { max: 5, pingable })], values, 'cfg:t.d.roles:', undefined, { ...picker(can), values: ids });

    assert.match((await pick(['1', '2'], true)).at(-1), /isn't mentionable/);
    assert.deepEqual(values.roles, ['1']);
    await pick(['1', '3'], true);
    assert.deepEqual(values.roles, ['1', '3']);
    await pick(['2'], true, true);
    assert.deepEqual(values.roles, ['2']);
    await pick(['1'], false);
    assert.deepEqual(values.roles, ['1']);
  });

  it('only lets a member pick a channel they can post in, or save a message with pings they may send', async () => {
    const channel = (id, open) => [id, { id, isThread: () => false, permissionsFor: () => ({ has: () => open }), toString: () => `<#${id}>` }];
    const everyone = { id: 'g', mentionable: false, guild: { id: 'g', ownerId: '9' } };
    const memberGuild = { id: 'g', ownerId: '9', channels: { cache: new Map([channel('1', true), channel('2', false)]) }, roles: { everyone, cache: new Map() } };
    const member = { id: '1', guild: memberGuild, permissions: { missing: () => [], has: () => false } };
    const values = { channel: null, message: null };

    const pick = (id, postable) =>
      submit((f) => [f.channel('channel', 'Channel', { types: [0], postable })], values, 'cfg:t.c.channel.set:', undefined, { isAnySelectMenu: () => true, member, values: id ? [id] : [] });
    assert.match((await pick('2', true)).at(-1), /You can't send messages in <#2>/);
    assert.equal(values.channel, null);
    await pick('1', true);
    assert.equal(values.channel, '1');
    await pick(null, true);
    assert.equal(values.channel, null);
    await pick('2', false);
    assert.equal(values.channel, '2');

    const write = (value, pingable) =>
      submit((f) => [f.text('message', 'Message', { max: 100, pingable })], values, 'cfg:t.e.message.submit:', { type: ComponentType.TextInput, customId: 'message', value }, { member });
    await assert.rejects(write('Hi @everyone', true), /\*\*Message\*\* pings @everyone/);
    assert.equal(values.message, null);
    await write('Hi all', true);
    assert.equal(values.message, 'Hi all');
    await write('Hi @everyone', false);
    assert.equal(values.message, 'Hi @everyone');
  });

  it('builds a saved button with no text, or with an emoji the bot lost', () => {
    const client = { emojis: { cache: new Map() } };
    const look = (label, emoji) => {
      const { label: text, emoji: icon } = storedButton(client, 'x', { label, emoji, style: 2 }, 'Ticket').toJSON();
      return [text, icon?.name];
    };
    assert.deepEqual(look('Close', '🔒'), ['Close', '🔒']);
    assert.deepEqual(look(' ', '🔒'), [undefined, '🔒']);
    assert.deepEqual(look(null, null), ['Ticket', undefined]);
    assert.deepEqual(look('', '<:gone:100000000000000004>'), ['Ticket', undefined]);
  });

  it('gives up on an uploaded file that never finishes downloading', async (t) => {
    const file = { name: 'a.txt', size: 1, url: 'https://cdn.discordapp.com/a.txt' };
    const interaction = { fields: { fields: new Map([['file', {}]]), getUploadedFiles: () => ({ first: () => file }) } };
    const timeout = new AbortController();
    t.mock.method(AbortSignal, 'timeout', () => timeout.signal);
    t.mock.method(globalThis, 'fetch', async (_url, { signal }) => ({
      ok: true,
      arrayBuffer: () => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    }));
    const read = readFileText(interaction, 'file', 1024);
    setImmediate(() => timeout.abort());
    await assert.rejects(read, /couldn't download that file/);
  });

  it('keeps an emoji whole where a long message is split into lines', async () => {
    const { json } = await render((f) => [f.text('text', 'Text', { max: 200, paragraph: true })], { text: `${'a'.repeat(69)}😀 more` });
    assert.ok(json.includes('😀'));
  });

  it('shows the default embed while nothing is saved, and Reset goes back to it', async () => {
    const fields = (f) => [f.embed('embed', 'Card', { fallback: { title: 'Default title' } })];
    const values = { embed: { color: '#112233' } };
    const [page] = await submit(fields, values, 'cfg:t.em.embed:');
    assert.ok(page.includes('Default title'));

    values.embed = { title: 'Mine' };
    const confirm = { type: ComponentType.TextInput, customId: 'confirm', value: 'reset' };
    const [after] = await submit(fields, values, 'cfg:t.em.embed.reset.submit:', confirm);
    assert.deepEqual(values.embed, {});
    assert.ok(after.includes('Default title'));
  });

  it('turns off the menu and every button but Add on an empty list', async () => {
    defineBrand(brand);
    defineSettings({ ...theme, runtime: () => ({}) });
    const list = defineCollection({
      id: 'l', title: 'Tags', noun: 'tag', path: () => ['Tags'], description: 'Tags.', max: 5,
      back: () => ({ page: definePage('home', () => ({})) }), list: async () => [], label: () => '', remove: () => {},
      create: { title: 'Add Tag', inputs: () => [], submit: () => {} },
      item: { store: {}, description: () => '', fields: () => [] },
    });
    const page = await new RouteStore().register(...list.routes).render(list.page, guild);
    const rows = page.components.flatMap((part) => part.toJSON().components).filter((part) => part.type === ComponentType.ActionRow);
    assert.equal(rows[0].components[0].disabled, true);
    assert.deepEqual(rows[1].components.map((button) => !!button.disabled), [true, true, false, true, true]);
  });

  it('puts a short warning under the box to type in, and any other above it', () => {
    const types = (lost) => confirmDelete('Delete', lost).setCustomId('x').toJSON().components.map((part) => part.type);
    assert.deepEqual(types('Its settings are lost.'), [ComponentType.Label]);
    for (const lost of ['This pings <@&1>.', 'One line.\nAnother.', 'a'.repeat(101)])
      assert.deepEqual(types(lost), [ComponentType.TextDisplay, ComponentType.Label]);
  });

  it('refuses an action on a setting that is turned off for now, and changes nothing', async () => {
    const values = { on: false };
    const [page, note] = await submit((f) => [f.toggle('on', 'On', { disabled: () => true })], values, 'cfg:t.on.on:');
    assert.equal(values.on, false);
    assert.match(page, /t\.on\.on/);
    assert.match(note, /can't be changed right now/);
  });

  it('registers whole forms, and refuses the same route twice', () => {
    const page = definePage('a', () => ({}));
    const store = new RouteStore().register(page, null, { routes: [defineAction('b', () => {})] });
    assert.deepEqual(store.list().map((route) => route.route), ['a', 'b']);
    assert.throws(() => store.register(page), /registered twice/);
  });
});

describe('scheduled jobs', () => {
  const store = () => {
    const rows = new Map();
    const matches = (row, where) =>
      Object.entries(where ?? {}).every(([key, value]) =>
        value instanceof Date ? row[key].valueOf() === value.valueOf()
        : value?.lte ? row[key] <= value.lte
        : value?.lt ? row[key] < value.lt
        : value?.in ? value.in.includes(row[key])
        : value?.not ? row[key] !== value.not
        : value?.notIn ? !value.notIn.includes(row[key])
        : row[key] === value);
    const pick = (where) => [...rows.values()].filter((row) => matches(row, where));
    return {
      rows,
      scheduledJob: {
        create: async ({ data }) => void rows.set(data.id, { ...data }),
        count: async ({ where }) => pick(where).length,
        findFirst: async ({ where }) => pick(where)[0] ?? null,
        findMany: async ({ where }) => pick(where).map((row) => ({ ...row })),
        updateMany: async ({ where, data }) => ({ count: pick(where).map((row) => Object.assign(row, data)).length }),
        deleteMany: async ({ where }) => ({ count: pick(where).filter((row) => rows.delete(row.id)).length }),
      },
    };
  };

  it('lets a handler ensure its own next run, and deletes the run it finished', async () => {
    const prisma = store();
    const jobs = new JobStore(prisma, { error() {}, warn() {}, debug() {} });
    let runs = 0;
    jobs.define('daily', async (_payload, { guildId }) => {
      runs++;
      assert.equal(await jobs.ensure('daily', guildId, new Date(Date.now() + 60_000), {}), true);
    }, { maxLateMs: 60_000 });
    await jobs.schedule('daily', 'g', new Date(Date.now() - 1), {});
    await jobs.poll();
    assert.equal(runs, 1);
    assert.equal(prisma.rows.size, 1);
    assert.ok([...prisma.rows.values()][0].runAt > new Date());
  });

  it("keeps a job that was claimed but never finished, for a later poll", async () => {
    const prisma = store();
    const jobs = new JobStore(prisma, { error() {}, warn() {}, debug() {} });
    jobs.define('once', () => new Promise(() => {}), { maxLateMs: 60_000 }); // never finishes, like a crash
    await jobs.schedule('once', 'g', new Date(Date.now() - 1), {});
    void jobs.poll();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(prisma.rows.size, 1, 'still queued while it runs');
    assert.ok([...prisma.rows.values()][0].runAt > new Date(), 'hidden from other polls for the lease');
  });

  it('gives jobs to the shard that has their server when the shard count changes', async () => {
    const [first, second] = ['100000000000000000', '100000000004194304']; // neighbours: one shard apart
    const prisma = store();
    const jobs = new JobStore(prisma, { error() {}, warn() {}, debug() {} });
    jobs.define('x', () => {}, { maxLateMs: 60_000 });
    const soon = new Date(Date.now() + 60_000);
    const inServer = await jobs.schedule('x', second, soon, {});
    const inTicket = await jobs.schedule('x', 'ticket-id', soon, { guildId: second });
    const other = await jobs.schedule('x', first, soon, {});
    const shards = () => [inServer, inTicket, other].map((id) => prisma.rows.get(id).shard);

    await jobs.assignShards((id) => shardOf(id, 4));
    assert.notEqual(shardOf(first, 4), shardOf(second, 4));
    assert.deepEqual(shards(), [shardOf(second, 4), shardOf(second, 4), shardOf(first, 4)]);
    await jobs.assignShards(() => 0);
    assert.deepEqual(shards(), [0, 0, 0]);
  });
});

describe('helpers for later', () => {
  it('stops waiting at the timeout, and returns the result when it comes first', async () => {
    assert.equal(await withTimeout(new Promise(() => {}), 5, 'late'), 'late');
    assert.equal(await withTimeout(Promise.resolve('ok'), 1000, 'late'), 'ok');
  });

  it('counts nested components and accessories', () => {
    const section = { components: [{}, {}], accessory: {} };
    assert.equal(countComponents({ components: [section, {}] }), 6);
    // Discord counts what's inside a collapsible's items and an overflow menu's groups, but not the items and groups
    const collapsible = { items: [{ label: 'More', components: [{}, section] }] };
    const overflow = { groups: [{ components: [{}, {}] }, { components: [{}] }] };
    assert.equal(countComponents({ components: [collapsible, { components: [overflow] }] }), 12);
  });

  it('reads role ids from a cached or a raw member, and spots Discord errors by code', () => {
    assert.deepEqual(memberRoleIds({ roles: ['1', '2'] }), ['1', '2']);
    assert.deepEqual(memberRoleIds({ roles: { cache: new Map([['3', {}]]) } }), ['3']);
    assert.equal(isDiscordError(new Error('x'), 10008), false);
  });
});

describe('shards and expired buttons', () => {
  it('accepts auto or a whole number of shards', () => {
    assert.deepEqual(['auto', '4', undefined].map((value) => baseEnv.SHARDING.parse(value)), ['auto', 4, undefined]);
    for (const value of ['0', '1.5', 'many']) assert.equal(baseEnv.SHARDING.safeParse(value).success, false);
  });

  it('answers an expired button privately, and only once', async () => {
    const replies = [];
    const interaction = { deferred: false, replied: false, reply: async (payload) => void replies.push(payload) };
    await frameworkHooks.onExpired(interaction);
    assert.ok(replies[0].content.endsWith(EXPIRED_MESSAGE));
    assert.equal(replies[0].flags, MessageFlags.Ephemeral);
    assert.equal(await answerExpired({ ...interaction, replied: true }), false);
    assert.equal(replies.length, 1);
  });
});

describe('SettingsStore', () => {
  const setup = () => {
    const rows = new Map();
    const cached = new Map();
    const table = {
      findUnique: async ({ where }) => rows.get(where.id) ?? null,
      findMany: async ({ where }) => [...rows.values()].filter((row) => row.on === where.on),
      upsert: async ({ where, create, update }) => {
        const { guildSettings, ...first } = create;
        rows.set(where.id, rows.has(where.id) ? { ...rows.get(where.id), ...update } : { id: where.id, ...first });
        return rows.get(where.id);
      },
    };
    const cache = {
      getOrLoad: async (key, _ttl, load, parse) => (cached.has(key) ? parse(cached.get(key)) : load()),
      set: async (key, { v }) => void cached.set(key, v),
    };
    const schemas = { afk: { parse: (row) => ({ on: false, count: 0, ...row }) } };
    return { rows, cached, store: new SettingsStore(cache, { schemas, tables: { afk: table } }) };
  };

  it('fills in defaults, and saves only what changed', async () => {
    const { rows, cached, store } = setup();
    assert.deepEqual(await store.get('g', 'afk'), { id: 'g', on: false, count: 0 });
    await store.update('g', 'afk', { id: 'other', on: true, count: undefined });
    assert.deepEqual(rows.get('g'), { id: 'g', on: true });
    assert.equal([...cached.values()][0].on, true);
    assert.equal((await store.all('afk', { on: true })).length, 1);
    assert.equal((await store.all('afk', { on: false })).length, 0);
  });

  it('runs changes to the same settings one at a time', async () => {
    const { rows, store } = setup();
    const add = async ({ count }) => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      return { count: count + 1 };
    };
    await Promise.all([store.update('g', 'afk', add), store.update('g', 'afk', add), store.update('g', 'afk', add)]);
    assert.equal(rows.get('g').count, 3);
  });
});

describe('what the bots share', () => {
  it('uses the bot prefix only in production', () => {
    const env = { DEV_GUILD_IDS: [], DEVELOPER_IDS: [] };
    const prefix = (NODE_ENV) => createConfig({ ...env, NODE_ENV }, { prefix: 'g!', statuses: [] }).prefix;
    assert.deepEqual(['development', 'staging', 'production'].map(prefix), ['-', '-', 'g!']);
  });

  it("tells Prisma's errors apart by code", async () => {
    const prismaError = (code) => Object.assign(new Error(code), { name: 'PrismaClientKnownRequestError', code });
    assert.equal(isUniqueViolation(prismaError('P2002')), true);
    assert.equal(isUniqueViolation(Object.assign(new Error('other'), { code: 'P2002' })), false);
    await assert.rejects(orMissing(Promise.reject(prismaError('P2025')), 'tag'), isUserError);
    await assert.rejects(orMissing(Promise.reject(prismaError('P1001')), 'tag'), /P1001/);
  });

  it('passes a message on until a module handles it, past one that fails', async () => {
    const errors = [];
    const pipeline = new MessagePipeline({ subscribe: () => {} }, { error: (message) => errors.push(message) });
    const seen = [];
    pipeline.use('late', 30, ['create'], () => seen.push('late'));
    pipeline.use('handles', 20, ['create'], (event) => (seen.push('handles'), markHandled(event, 'handles')));
    pipeline.use('broken', 10, ['create'], () => { throw new Error('boom'); });
    pipeline.use('edits', 0, ['update'], () => seen.push('edits'));
    await pipeline.run({ kind: 'create', message: {}, previous: null, handled: false, handledBy: null });
    assert.deepEqual(seen, ['handles']);
    assert.equal(errors.length, 1);
  });

  it('counts servers and members in the status, of one server when it is set', async () => {
    const cache = new Collection([['1', { id: '1', memberCount: 1500 }], ['2', { id: '2', memberCount: 40 }]]);
    const shown = [];
    const client = { guilds: { cache }, user: { setActivity: ({ name }) => shown.push(name) } };
    const statuses = [{ name: '{servers} servers, {members} members' }];
    await rotateStatus(client, { statuses, communityGuildId: null }, {});
    await rotateStatus(client, { statuses, communityGuildId: '2' }, {});
    assert.deepEqual(shown, ['2 servers, 1.5K members', '2 servers, 40 members']);
  });
});
