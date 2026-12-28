# @guardhq/store
**Everything our Discord bots share: the client, stores, settings panel, UI, and utils.**

<div>
  <img src="https://readmebadges.netlify.app/badges/made-with-ts.svg" alt="Made with TypeScript" />
  <img src="https://readmebadges.netlify.app/badges/made-with-love.svg" alt="Made with love" />
</div>


## 📦 Installation
```bash
$ npm install @guardhq/store @guardhq/framework @guardhq/chalk discord.js node-cron redis zod # via npm
$ yarn add @guardhq/store @guardhq/framework @guardhq/chalk discord.js node-cron redis zod    # via yarn
$ pnpm add @guardhq/store @guardhq/framework @guardhq/chalk discord.js node-cron redis zod    # via pnpm
```
**Requirements:** Node.js 22.12 or newer, discord.js 14.29 or newer, a database with Prisma, and Redis.


## 🪴 Getting Started
Each bot only sets what is different about it.
```ts
// core/config.ts
import { createConfig, loadEnv } from '@guardhq/store';
import { ActivityType } from 'discord.js';

export const env = loadEnv('golu'); // names the health file: /tmp/golu-health
export const config = createConfig(env, {
  prefix: 'g!', // `-` outside production
  statuses: [{ name: 'Helping {servers} servers', type: ActivityType.Custom }],
});
```
```ts
// core/client.ts
import { BotClient as CoreClient, createBotLogger } from '@guardhq/store/discord';

export const logger = createBotLogger(env, config);

export class BotClient<Ready extends boolean = boolean> extends CoreClient<Ready> {
  declare readonly database: Database;
  declare readonly modules: BotModules;

  constructor() {
    super({ rootDir, env, config, logger, createModules, createDatabase: (cache) => new Database(cache) });
  }
}
```
```ts
// index.ts
import { createBot } from '@guardhq/framework';

const client = new BotClient();
createBot({ client, token: env.DISCORD_TOKEN, logger, shutdown: (reason) => client.shutdown(reason) });
```
`BotClient` makes every store, connects them, starts your modules, and stops it all in order. `Database` is your own class, made from `PrismaStore`.

Bots should load this package as CommonJS. Using `import()` on it from a CommonJS bot loads a second copy, without your settings.


## 📘 Imports
| Import | What's in it |
| --- | --- |
| `@guardhq/store` | `RedisStore`, `PrismaStore`, `CronStore`, `TimerStore`, `EventStore`, and the logger, env, config, brand, and errors. |
| `@guardhq/store/discord` | `BotClient`, `BotModule`, `RedisCooldownStore`, the message and join pipelines, and the developer commands. |
| `@guardhq/store/jobs` | `JobStore`. |
| `@guardhq/store/emojis` | `EmojiStore` and the emoji upload command. |
| `@guardhq/store/settings` | `SettingsStore`, `RouteStore`, and the settings panel. |
| `@guardhq/store/schema` | zod fields for database rows. A bad value becomes the default. |
| `@guardhq/store/ui` | Buttons, rows, replies, message rendering, and `frameworkHooks`. |
| `@guardhq/store/utils` | Time, text, permission, template, and Discord helpers, and `TtlStore`. |


## 🗃️ Stores
| Store | What it does |
| :---: | --- |
| `RedisStore` | Caches values, and makes locks so only one shard does something. The bot keeps working without Redis. |
| `PrismaStore` | The bot's database. Extend it with a repository for each kind of data. |
| `SettingsStore` | Loads and saves each server's settings, cached in Redis. |
| `RouteStore` | Finds and runs the page or action behind every button in the settings panel. |
| `JobStore` | Runs something once at a set time, like ending a giveaway. Saved in the database, so it survives restarts. |
| `CronStore` | Runs something again and again on a cron schedule. |
| `TimerStore` | Runs something after a short delay. Lost on a restart. |
| `EventStore` | The bot's own events, so modules can react to each other. |
| `EmojiStore` | The bot's emojis, for the dev or the live app. |
| `RedisCooldownStore` | Command cooldowns shared between shards. Uses memory while Redis is down. |
| `TtlStore` | Values in memory that expire. |
| `ModuleStore`, `DiscordStore` | Start and stop the modules, and pass them Discord's events. Both come from the framework. |

`JobStore` needs a `ScheduledJob` model with `id`, `name`, `guildId`, `shard`, `payload` (JSON), and `runAt`.


## 🧩 Modules
A module is one feature of the bot. It gets the logger, database, and stores.
```ts
import { BotModule, type ModuleContext } from '@guardhq/store/discord';

export class WelcomeModule extends BotModule {
  constructor(ctx: ModuleContext) {
    super(ctx, 'welcome', 'green');
  }

  override setup() {
    this.on('guildMemberRemove', (member) => this.logger.info(`${member.id} left.`));
    this.onJoin(10, ({ member }) => member.send('Welcome!'));
    this.schedule('cleanup', '0 4 * * *', () => this.logger.info('Cleaning up.'));
  }
}
```
`onJoin` and `onMessage` run in order, lowest number first, until a module calls `markHandled(event, this.name)`. New members are passed on once they finish membership screening.


## ⚙️ Settings Panel
Give a module a `settingsSection`, and `SettingsModule` adds it to the `/settings` panel.
```ts
import { defineSection, featureStore, type SettingsOf } from '@guardhq/store/settings';

readonly settingsSection = defineSection<SettingsOf<'welcome'>>({
  id: 'welcome',
  title: 'Welcome',
  emoji: '👋',
  category: 'members',
  description: 'Greets new members.',
  store: featureStore('welcome'),
  fields: (f) => [
    f.toggle('enabled', 'Welcome Messages', { placement: 'header' }),
    f.channel('channelId', 'Channel', { types: [ChannelType.GuildText], postable: true }),
    f.text('message', 'Message', { max: 2000, paragraph: true, pingable: true }),
  ],
});
```
Tell TypeScript about your settings and categories:
```ts
declare module '@guardhq/store/settings' {
  interface SettingsFeatures { welcome: WelcomeSettings }
  interface SettingsCategories { members: true }
}
```
Then connect the panel. It looks for its store and module under these exact names:
```ts
defineSettings({ emojis, spaced, gap, categories });

readonly settings = new SettingsStore(cache, { schemas, tables }); // in your Database
settings: new SettingsModule(ctx, modules),                        // in createModules

export default settingsCommand();   // commands/settings.ts
export default settingsComponent(); // components/settings.ts
```

- `defineSettings` also takes `permission` (Manage Server by default), `colors`, and `texts`.
- `f.emoji` only takes an emoji the bot can use, and `f.buttonLook` edits a button's label, emoji, and color in one modal.
- Set `pingable: true` on a role picker whose roles the bot pings. Members can then only add roles they may ping themselves. On an `f.text`, it does the same for the pings typed in the message.
- Set `postable: true` on an `f.channel` the bot posts in. Members can then only pick a channel they can post in themselves.
- Build a button saved with `f.buttonLook` with `storedButton` from `@guardhq/store/ui`. It still works when the text was cleared or the emoji was deleted.
- Use `defineCollection` for lists, like tags or menus, and `f.custom` for a field you draw yourself.
- A greyed-out button can still be pressed on an old panel. Forms and collections check this themselves. For your own actions, use `guarded(route, allows)`.


## 🎨 Brand and Emojis
The UI helpers draw with your bot's emojis, colors, and name, so set both before using them:
```ts
defineBrand({ name: 'Golu', accent, embedColor, positive, negative, guideUrl });
export const store = new EmojiStore(names, manifest, stage); // `names` needs the keys in `UiEmojiKey`
```
`runEmojiCli({ names, manifest, folders })` makes the script that uploads them:
```bash
$ pnpm emojis check             # what's missing or not used
$ pnpm emojis sync <dev|prod>   # uploads them, with --replace and --prune if you want
```


## 🛡️ Pings
`renderTemplate` only lets a ping through if it's typed in the template, or comes from a variable named `mention` or ending in `.mention`. A nickname can't ping a role or everyone. `pingable: true` checks what's typed in a setting. Anywhere else, use `assertCanSendPings` before you save the template.


## 👑 Developer Commands
Make a one-line file for each command:
```ts
export default publishCommand({ isDevelopment: config.isDevelopment, devGuildIds: config.devGuildIds, emojis, logger });
```
| Command | What it does |
| :---: | --- |
| `evalCommand` | Runs code. Also takes `accessCode`, needed outside development, and `secrets`, which it hides from the output. |
| `publishCommand` | Publishes, clears, or exports the slash commands. |
| `reloadCommand` | Reloads a command, component, or listener. Only works in development. |


## 🌐 Sharding
Start the bot with the framework's [`createShards`](https://github.com/guardhq/framework#readme) when `SHARDING` is set. Each shard is named in the logs, has its own health file, and gets the saved jobs of its servers.

- Do work that covers every server only where `client.isPrimaryShard` is true.
- Keep what other shards need in Redis or the database, not in memory.
- Every shard opens its own database pool, so check the total against your database's connection limit.


## 📋 Options

### BotClient
| Option | Default | Description |
| :---: | :---: | --- |
| `rootDir` | *required* | The folder with the bot's `commands` and `components`. |
| `env`, `config`, `logger` | *required* | From `loadEnv`, `createConfig`, and `createBotLogger`. |
| `createDatabase` | *required* | Makes the bot's `PrismaStore`. |
| `createModules` | *required* | Makes the bot's modules. |
| `clientOptions` |  | Replaces the shared discord.js options, like `intents`. |
| `hooks` | `frameworkHooks` | The framework's hooks, for cooldowns, errors, and expired buttons. |

### Environment
| Variable | Default | Description |
| :---: | :---: | --- |
| `DISCORD_TOKEN` | *required* | The bot's token. |
| `DATABASE_URL`, `REDIS_URL` | *required* | Where the database and Redis are. |
| `NODE_ENV` | `development` | `development`, `staging`, or `production`. |
| `DEVELOPER_IDS`, `DEV_GUILD_IDS` |  | Who can use the developer commands, and where commands are published in development. Split with commas. |
| `SHARDING` |  | How many shards to run, or `auto`. |
| `DATABASE_SCHEMA`, `REDIS_PREFIX` |  | Keeps bots that share a server apart. |
| `REDIS_CLEAR` | In development | Clears cached settings and lists on start. |
| `EVAL_CODE` |  | The access code for `eval` outside development. |
| `PRESENCE_INTENT` | `false` | Turns the presence intent on. |
| `CHALK_DEBUG` | Outside production | Shows debug logs. |
| `CHALK_TIMESTAMPS` | In production | Shows timestamps in logs. |
| `CHALK_FILE`, `CHALK_WEBHOOK` |  | A log file and a Discord webhook to also log to. |
| `HEALTH_FILE` | `/tmp/<name>-health` | Written every 30 seconds while the bot is healthy. |
| `GUIDE_URL`, `BRAND_COLOR` |  | For the bot to pass to `defineBrand`. |
| `TRANSCRIPTS_URL`, `TRANSCRIPTS_TOKEN` |  | The transcripts site. Set both or neither. |

For variables only one bot has, add them to `baseEnv` and pass your schema to `parseEnv`.


## 🪴 Support
[![Discord](https://discordwidgets.vercel.app/widgets/invite/vamQMmYBNN?theme=dark)](https://discord.gg/invite/vamQMmYBNN)
