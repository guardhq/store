import { readdir, readFile, writeFile } from 'node:fs/promises';
import type { EmojiNames, EmojiStage } from './types';
import { errorMessage } from '../shared/errors';
import { sleep } from '../shared/utils/async';
import { REST, Routes } from 'discord.js';
import { createHash } from 'node:crypto';
import path from 'node:path';


interface Stored {
  id: string;
  hash: string;
  animated: boolean;
}
type Manifest = Record<EmojiStage, { appId: string | null; emojis: Record<string, Stored> }> & { plain: string[] };
const EMPTY_MANIFEST: Manifest = { dev: { appId: null, emojis: {} }, prod: { appId: null, emojis: {} }, plain: [] };
interface AppEmoji {
  id: string;
  name: string;
  animated: boolean;
}

export interface EmojiCliOptions {
  names: EmojiNames;
  manifest: string;
  folders: readonly string[];
  argv?: readonly string[];
}

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
let options!: EmojiCliOptions;

const NAME = /^[A-Za-z0-9_]{2,32}$/;
const usage = 'Usage: pnpm emojis check | pnpm emojis sync <dev|prod> [--replace] [--prune]';

const save = (manifest: Manifest) => writeFile(options.manifest, `${JSON.stringify(manifest, sortKeys, 2)}\n`);

function sortKeys(_key: string, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}

async function folderFiles() {
  const files = new Map<string, string>();
  for (const folder of options.folders) {
    for (const style of ['tile', 'plain', 'progressbar', 'colors']) {
      for (const file of await readdir(path.join(folder, style)).catch(() => [])) {
        const ext = path.extname(file).toLowerCase();
        if (!TYPES[ext]) continue;
        const name = path.basename(file, path.extname(file));
        if (!NAME.test(name))
          throw new Error(`${style}/${file} needs a name of 2 to 32 letters, digits or underscores.`);
        if (files.has(name)) throw new Error(`${name} is in the emoji folders twice.`);
        files.set(name, path.join(folder, style, file));
      }
    }
  }
  return files;
}

const usedNames = () => new Set<string>(Object.values(options.names).flat());

function tokenFor(stage: EmojiStage) {
  const own = process.env[stage === 'dev' ? 'DISCORD_TOKEN_DEV' : 'DISCORD_TOKEN_PROD'];
  const matches = (process.env.NODE_ENV ?? 'development') === (stage === 'dev' ? 'development' : 'production');
  const token = own ?? (matches ? process.env.DISCORD_TOKEN : undefined);
  if (!token)
    throw new Error(
      `No token for ${stage}. Set ${stage === 'dev' ? 'DISCORD_TOKEN_DEV' : 'DISCORD_TOKEN_PROD'} in .env.`,
    );
  return token;
}

async function check(manifest: Manifest) {
  const files = await folderFiles();
  const used = usedNames();
  const report = (label: string, list: string[]) =>
    console.log(`${label} (${list.length})${list.length ? `\n  ${list.sort().join(', ')}` : ''}`);
  report(
    'Used in code but not in the folder',
    [...used].filter((name) => !files.has(name)),
  );
  for (const stage of ['dev', 'prod'] as const)
    report(
      `Not uploaded to ${stage}`,
      [...files.keys()].filter((name) => !manifest[stage].emojis[name]),
    );
  report(
    'In the folder but not used in code',
    [...files.keys()].filter((name) => !used.has(name)),
  );
}

async function sync(manifest: Manifest, stage: EmojiStage, flags: Set<string>) {
  const rest = new REST().setToken(tokenFor(stage));
  const app = (await rest.get(Routes.currentApplication())) as { id: string; name: string };
  const state = manifest[stage];
  if (state.appId && state.appId !== app.id)
    throw new Error(`The ${stage} token belongs to ${app.name}, not the app saved for ${stage}.`);
  state.appId = app.id;
  console.log(`Syncing ${options.folders.join(' and ')} to ${app.name} (${stage})`);

  const { items } = (await rest.get(Routes.applicationEmojis(app.id))) as { items: AppEmoji[] };
  const byId = new Map(items.map((emoji) => [emoji.id, emoji]));
  const byName = new Map(items.map((emoji) => [emoji.name, emoji]));
  const files = await folderFiles();
  manifest.plain = [...files]
    .filter(([, file]) => !file.includes(`${path.sep}tile${path.sep}`))
    .map(([name]) => name)
    .sort();
  const done = {
    uploaded: [] as string[],
    replaced: [] as string[],
    renamed: [] as string[],
    adopted: [] as string[],
    kept: [] as string[],
    changed: [] as string[],
  };

  const upload = async (name: string, file: string, hash: string) => {
    const data = await readFile(file);
    const image = `data:${TYPES[path.extname(file).toLowerCase()]};base64,${data.toString('base64')}`;
    const created = (await rest.post(Routes.applicationEmojis(app.id), { body: { name, image } })) as AppEmoji;
    state.emojis[name] = { id: created.id, hash, animated: created.animated };
    await save(manifest);
    await sleep(500);
  };

  const known = (name: string) => !!state.emojis[name] && byId.has(state.emojis[name].id);
  const ordered = [...files].sort(([a], [b]) => Number(known(b)) - Number(known(a)));
  for (const [name, file] of ordered) {
    const hash = createHash('sha1')
      .update(await readFile(file))
      .digest('hex');
    const stored = state.emojis[name];
    const claimed =
      byName.get(name) &&
      Object.entries(state.emojis).some(
        ([other, entry]) => other !== name && files.has(other) && entry.id === byName.get(name)!.id,
      );
    const taken = byName.get(name);
    const previous = stored && byId.get(stored.id);
    let live = previous ?? (claimed ? undefined : taken);
    if (previous && previous.name !== name && taken && taken.id !== previous.id && !claimed) {
      live = taken;
      done.kept.push(`${name} (the old ${previous.name} was left alone)`);
    }
    if (!live) {
      await upload(name, file, hash);
      done.uploaded.push(name);
      continue;
    }
    if (live.name !== name) {
      await rest.patch(Routes.applicationEmoji(app.id, live.id), { body: { name } });
      done.renamed.push(`${live.name} → ${name}`);
    }
    const savedHash = stored?.id === live.id ? stored.hash : '';
    if (savedHash && savedHash !== hash) {
      if (!flags.has('--replace') && savedHash !== 'stale') {
        done.changed.push(name);
        continue;
      }
      await rest.delete(Routes.applicationEmoji(app.id, live.id));
      await upload(name, file, hash);
      done.replaced.push(name);
      continue;
    }
    if (!savedHash) done.adopted.push(name);
    state.emojis[name] = { id: live.id, hash, animated: live.animated };
  }

  const orphans = items.filter(
    (emoji) => !files.has(emoji.name) && ![...files.keys()].some((name) => state.emojis[name]?.id === emoji.id),
  );
  for (const name of Object.keys(state.emojis)) if (!files.has(name)) delete state.emojis[name];
  if (flags.has('--prune')) for (const emoji of orphans) await rest.delete(Routes.applicationEmoji(app.id, emoji.id));
  await save(manifest);

  for (const [label, list] of Object.entries(done))
    if (list.length) console.log(`${label} (${list.length}): ${list.join(', ')}`);
  if (done.changed.length)
    console.log('Images changed since they were uploaded. Run again with --replace to upload the new ones.');
  if (orphans.length)
    console.log(
      `${flags.has('--prune') ? 'Deleted' : 'Not in the folder, left alone (use --prune to delete)'} ` +
        `(${orphans.length}): ${orphans.map((emoji) => emoji.name).join(', ')}`,
    );
  const missing = [...usedNames()].filter((name) => !state.emojis[name]);
  if (missing.length) console.log(`Used in code but missing (${missing.length}): ${missing.join(', ')}`);
}

export async function runEmojiCli(cliOptions: EmojiCliOptions) {
  options = cliOptions;
  try {
    const [command, stage, ...rest] = options.argv ?? process.argv.slice(2);
    const manifest = (await readFile(options.manifest, 'utf8').then(JSON.parse, (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' && command === 'sync') return EMPTY_MANIFEST;
      throw error;
    })) as Manifest;
    if (command === 'check') return await check(manifest);
    if (command === 'sync' && (stage === 'dev' || stage === 'prod')) return await sync(manifest, stage, new Set(rest));
    console.log(usage);
    process.exitCode = 1;
  } catch (error) {
    console.error(errorMessage(error));
    process.exitCode = 1;
  }
}
