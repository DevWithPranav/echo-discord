# Echo Discord

A modular, production-ready template for building Discord bots with [discord.js](https://discord.js.org) v14.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.19.0-339933.svg?logo=node.js&logoColor=white)](https://nodejs.org)
[![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2.svg?logo=discord&logoColor=white)](https://discord.js.org)

Echo Discord gives you the structure a real bot needs from day one: file-based commands, events and components; automatic sharding; one database API that works across five databases; structured logging; and centralized error reporting. You write features, not boilerplate.

## Table of Contents

- [Features](#features)
- [Requirements](#requirements)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
  - [Bot settings](#bot-settings)
- [Development](#development)
  - [Development mode](#development-mode)
  - [Generating files](#generating-files)
- [Usage](#usage)
  - [Slash Commands](#slash-commands)
  - [Command rules](#command-rules)
  - [Autocomplete](#autocomplete)
  - [Context menu commands](#context-menu-commands)
  - [Subcommands](#subcommands)
  - [Events](#events)
  - [Components](#components)
  - [Translations](#translations)
  - [Scheduled tasks](#scheduled-tasks)
- [Database](#database)
- [Docker](#docker)
  - [Health check](#health-check)
- [CI/CD](#cicd)
- [Logging and Error Handling](#logging-and-error-handling)
- [Scripts](#scripts)
- [Project Structure](#project-structure)
- [Contributing](#contributing)
- [Reporting Issues](#reporting-issues)
- [License](#license)

## Features

- **File-based handlers.** Commands, events, buttons, select menus and modals are loaded automatically from their folders. Add a file and it is live.
- **Automatic sharding.** The bot starts through discord.js's `ShardingManager`, which picks the shard count and respawns shards that crash.
- **Configured, not coded.** Intents, presence, command registration, error replies, user-facing texts, logging, sharding and folder layout are all set in `config/bot.yml` and checked at startup.
- **One database API, many backends.** Define a model once and use the same `create` / `find` / `update` / `delete` calls on Cloudflare D1, SQLite, MongoDB, MySQL/MariaDB or PostgreSQL. Tables and columns are created on startup.
- **Fast development loop.** `npm run start:dev` restarts the bot when you save, and `npm run make:command` (and friends) create working starter files.
- **Interactive setup.** `npm run setup` collects your credentials, configures the database and installs only the driver you need.
- **Structured logging.** Winston-based logging with daily-rotated, compressed log files and colored console output in development.
- **Centralized error handling.** Errors are reported to a Discord channel with a reference code, and users get a friendly message with the same code.
- **Subcommands as files.** `/ticket open` and `/ticket close` live in their own files and are combined into one command.
- **Translations.** Users see your texts, and the framework's, in their Discord language.
- **Scheduled tasks.** Files in `src/tasks/` run on a cron schedule or an interval while the bot is online.
- **Health check.** An endpoint that reports whether every shard is connected to Discord, used by Docker and deploys.
- **Command rules.** Commands and components can declare a cooldown, the permissions the user or the bot needs, and whether they are server-only or owner-only. The framework checks them and replies to the user.
- **Graceful shutdown.** On `SIGINT` / `SIGTERM` the bot disconnects from Discord and closes the database connection.

## Requirements

- [Node.js](https://nodejs.org) 20.19.0 or later
- A Discord application with a bot user ([Discord Developer Portal](https://discord.com/developers/applications))
- A database account or server, unless you use SQLite or run without a database

## Quick Start

**1. Create a project.**

```bash
npm create echo-discord@latest my-bot
cd my-bot
```

This copies the framework into `my-bot`, installs its dependencies and runs `git init`. Add `--no-install` or `--no-git` to skip those steps, or `--yes` to accept the defaults. `pnpm create echo-discord`, `yarn create echo-discord` and `bun create echo-discord` work too.

To work on the framework itself instead, clone the repository and run `npm install`:

```bash
git clone https://github.com/DevWithPranav/echo-discord.git
cd echo-discord
npm install
```

**2. Run the interactive setup.**

```bash
npm run setup
```

The setup asks for your bot token and application ID (if they are not already in `.env`), and for the database to use and its connection details. It then installs that database's driver, offers to remove drivers you no longer need, and tests the connection.

**3. Choose your intents (optional).**

By default the bot only uses the `Guilds` intent, which is all that slash commands, buttons, select menus and modals need. If your features need more, such as member events or message content, add them under `client.intents` in `config/bot.yml`. Privileged intents (`GuildMembers`, `GuildPresences`, `MessageContent`) must also be enabled on your application's **Bot** page in the Developer Portal, or the bot cannot log in.

**4. Start the bot.**

```bash
npm start           # production: sharded, settings as configured
npm run start:dev   # while developing: restarts on every save
```

On startup the bot connects to the database (if one is configured), creates any missing tables or columns, loads all handlers, registers slash commands with Discord if they changed, and logs in.

**5. Add your first command.**

```bash
npm run make:command hello
```

This creates `src/commands/general/hello.js`. Edit it, save, and `start:dev` restarts the bot with it. See [Generating files](#generating-files) for buttons, events, models and more.

## Configuration

Configuration lives in three files:

| File | Purpose |
|---|---|
| `.env` | Secrets and runtime settings. Never commit this file. |
| `config/bot.yml` | How the bot behaves: client options, presence, command registration, error replies, texts, logging, sharding and folders. See [Bot settings](#bot-settings). |
| `config/database.yml` | Which database to use and how to connect. Refers to secrets in `.env` with `${NAME}` placeholders. |

`npm run setup` writes both files for you. To configure by hand, copy `.env.example` to `.env` and edit the values.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `BOT_TOKEN` | Yes | Bot token from the Developer Portal. Regenerate it immediately if it leaks. |
| `DISCORD_ID` | Yes | Application ID, used to register slash commands. |
| `BOT_OWNER_IDS` | No | Comma-separated user IDs allowed to use `ownerOnly` commands (`ownerIds`). Default: the application's owner or team. |
| `DEV_GUILD_ID` | No | Server ID for registering slash commands instantly while developing (`commands.scope: guild` in `config/bot.yml`). |
| `NODE_ENV` | No | `development` (default) or `production`. In production, `logging.level: auto` means `info` and `logging.console: auto` turns console output off. |
| `BOT_ERROR_LOG_CHANNEL` | No | Channel ID where error reports are posted (`logging.channels.errors`). |
| `DB_LOG_CHANNEL_ID` | No | Channel ID where the database connection status is posted at startup (`logging.channels.database`). |
| `LOG_LEVEL` | No | Overrides `logging.level`: `error`, `warn`, `info`, `http`, `verbose`, `debug` or `silly`. |
| `LOG_PATH` | No | Overrides `logging.directory`. Default: `./logs`. |
| `SERVICE_NAME` | No | Overrides `logging.serviceName`, which is attached to every log entry. |
| `DATABASE_CONFIG` | No | Path to an alternative database config file. Default: `config/database.yml`. |
| `BOT_CONFIG` | No | Path to an alternative bot config file. Default: `config/bot.yml`. |
| `HEALTH_PORT` | No | Port of the health endpoint (`health.port`). Default: `8080`. |

Database credentials (`MONGO_URI`, `POSTGRES_URL`, and so on) are listed under [Supported databases](#supported-databases).

The variables marked "Overrides" are read through `${NAME}` placeholders in `config/bot.yml`, so you can change the setting in either place, or replace the placeholder with a fixed value.

### Bot settings

Everything in `config/bot.yml` is optional: a missing setting uses its default, and the shipped file lists every setting with its default and an explanation. Invalid values stop the bot at startup with the name of the setting, for example `config/bot.yml: presence.status must be one of online, idle, dnd, invisible (got "busy")`. Restart the bot after editing the file.

| Section | What it controls |
|---|---|
| `client` | Gateway `intents`, `partials`, `allowedMentions` (by default the bot can only ping users, never `@everyone` or roles) and `cacheLimits` to cap memory use. |
| `presence` | Online `status` and the `activities` shown under the bot's name, rotated every `interval` seconds in `random` or `sequential` `order`. |
| `commands` | Register slash commands `global`ly or in specific `guildIds`, whether to register them automatically at startup (`autoDeploy`), and a `defaultCooldown`. |
| `ownerIds` | Who may use `ownerOnly` commands and components. Empty means the application's owner or team members. |
| `errors` | Whether error replies are `ephemeral`, their embed `color`, the length of the error code, and an optional `supportUrl` button. |
| `messages` | Every text users see: unknown command or component, missing permissions, cooldowns, server-only and owner-only notices, and the error reply. `{placeholders}` are filled in when sent. |
| `logging` | Log `level`, `directory`, `console` output, file rotation (`files.maxSize`, `files.maxDays`) and the Discord channels for error reports and database status. |
| `sharding` | Whether to shard at all, `totalShards`, `respawn`, and spawn timing. With `enabled: false` the bot runs in a single process. |
| `paths` | The folders commands, events, components, handlers and database models are loaded from. |
| `translations` | The `defaultLocale` users fall back to, and whether to try the server's language too. See [Translations](#translations). |
| `tasks` | Whether scheduled tasks run, and the time zone for cron schedules. See [Scheduled tasks](#scheduled-tasks). |
| `health` | The health endpoint's `host`, `port` and `path`, or `enabled: false`. See [Health check](#health-check). |
| `development` | Overrides used only by `npm run start:dev`. Any setting above can go here. See [Development mode](#development-mode). |

For example, to show a rotating status and send error replies publicly:

```yaml
presence:
  status: idle
  activities:
    - "Helping 1,000 servers"            # a custom status
    - { type: Watching, name: "for /help" }
  interval: 300

errors:
  ephemeral: false
  supportUrl: https://discord.gg/your-invite
```

Settings are available in your own code too:

```js
import { botConfig } from "../../bot/config.js";

if (botConfig.commands.scope === "guild") { /* ... */ }
```

## Development

### Development mode

```bash
npm run start:dev
```

Development mode is for working on your bot; use `npm start` in production. It:

- **Restarts the bot when you save** a file in `src/`, `config/` or the folders under `paths`, or change `.env`. Type `rs` and Enter to restart by hand. If the bot crashes, it waits for your next save instead of restarting in a loop.
- **Runs one process** without the sharding manager, so restarts take a second or two.
- **Applies the `development` section** of `config/bot.yml` on top of your other settings. By default it registers commands in your test server and logs everything to the console:

  ```yaml
  development:
    commands:
      scope: guild      # uses DEV_GUILD_ID from .env
    logging:
      level: debug
      console: true
  ```

  Set `DEV_GUILD_ID` in `.env` to your test server's ID. Commands registered in one server update instantly, while global commands can take a while to appear. Without it, the bot warns you and registers commands globally.

> [!TIP]
> Use a separate application (bot token) for development. If the same application also runs in production, its global commands and your test server's commands both show up in your test server.

### Generating files

Generators create a working starter file in the right folder. Leave out the name to be asked for everything:

| Command | Creates |
|---|---|
| `npm run make:command <name>` | A slash command in `src/commands/general/`. |
| `npm run make:context <name>` | A user or message context menu command. |
| `npm run make:component <customId>` | A button, select menu or modal handler. `{placeholders}` in the customId become values, as in `ticket:close:{id}`. |
| `npm run make:event <EventName>` | An event listener, such as `guildMemberAdd`. It tells you if the event needs an intent you haven't enabled. |
| `npm run make:subcommand <command> <name>` | A subcommand file, plus its command folder's `_command.js` (and `_group.js` with `--group`) if missing. |
| `npm run make:model <Name>` | A database model in `src/database/models/`. |
| `npm run make:task <name>` | A scheduled task in `src/tasks/`. Default: every hour. |
| `npm run make:locale <locale>` | A translation file such as `src/locales/de.yml`, prefilled with the framework's texts. |

Options go after `--`:

```bash
npm run make:command ban -- --description "Ban a member" --category moderation
npm run make:context "Report message" -- --type message
npm run make:component "poll:vote:{option}" -- --kind select
npm run make:event guildCreate -- --once
npm run make:model Ticket -- --table support_tickets
npm run make:subcommand ticket reset -- --group admin
npm run make:task daily-report -- --cron "0 9 * * *"
npm run make:locale es-ES
```

Existing files are never overwritten unless you add `--force`.

## Usage

### Slash Commands

Create a file in `src/commands/<category>/`. Each category is a folder; the folder name is for your own organization only.

```js
// src/commands/util/hello.js
import { SlashCommandBuilder } from "discord.js";

export default {
  data: new SlashCommandBuilder()
    .setName("hello")
    .setDescription("Greets you"),

  async execute(client, interaction) {
    await interaction.reply(`Hello, ${interaction.user.username}!`);
  },
};
```

Commands are registered with Discord when the bot starts, but only if they changed since the last registration, so restarts are fast. By default they are registered globally. While developing, set `commands.scope: guild` in `config/bot.yml` and `DEV_GUILD_ID` in `.env` to register them in your test server only, where changes appear instantly. Errors thrown from `execute` are caught and sent to the central error handler.

### Command rules

Add any of these to a command (or component) file. The framework checks them before `execute` runs and, if one fails, replies to the user with the matching text from `messages` in `config/bot.yml`.

```js
export default {
  data: new SlashCommandBuilder().setName("ban").setDescription("Ban a member"),

  cooldown: 10,                      // seconds each user must wait between uses
  userPermissions: ["BanMembers"],   // the user needs these
  botPermissions: ["BanMembers"],    // the bot needs these in this channel
  guildOnly: true,                   // not in DMs
  ownerOnly: false,                  // only ownerIds from config/bot.yml

  async execute(client, interaction) { /* ... */ },
};
```

| Rule | Notes |
|---|---|
| `cooldown` | Per user and per command. Commands without one use `commands.defaultCooldown` (default `0`, none); set `cooldown: 0` to opt out. The user sees a live countdown. |
| `userPermissions` / `botPermissions` | Names from discord.js `PermissionFlagsBits`, such as `ManageGuild`. A file that needs permissions only works in servers. `requiredPermissions` still works as the old name for `botPermissions`. |
| `guildOnly` | To also hide the command in DMs, use `.setContexts(InteractionContextType.Guild)` on the builder. |
| `ownerOnly` | Owners come from `ownerIds` in `config/bot.yml` (or `BOT_OWNER_IDS`), or else the application's owner or team in the Developer Portal. |

A file with an unknown permission name or an invalid rule is skipped at startup with a warning that says why.

> [!TIP]
> `userPermissions` is enforced by the bot. To also hide a command from members who can't use it, add `.setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)` to the builder; server admins can then adjust it in Server Settings → Integrations.

### Autocomplete

Mark an option with `.setAutocomplete(true)` and add an `autocomplete` function. It runs as the user types:

```js
export default {
  data: new SlashCommandBuilder()
    .setName("color")
    .setDescription("Pick a color")
    .addStringOption((option) => option.setName("name").setDescription("Color").setAutocomplete(true)),

  async autocomplete(client, interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    const colors = ["red", "green", "blue"].filter((color) => color.startsWith(typed));
    await interaction.respond(colors.map((color) => ({ name: color, value: color })));
  },

  async execute(client, interaction) {
    await interaction.reply(`You picked ${interaction.options.getString("name")}.`);
  },
};
```

Discord can't show an error for autocomplete, so if `autocomplete` throws, the error is logged and the user sees an empty list.

### Context menu commands

Commands in the right-click **Apps** menu of a user or a message live in `src/commands/` too. Use a `ContextMenuCommandBuilder`:

```js
// src/commands/moderation/report.js
import { ApplicationCommandType, ContextMenuCommandBuilder, MessageFlags } from "discord.js";

export default {
  data: new ContextMenuCommandBuilder()
    .setName("Report message")
    .setType(ApplicationCommandType.Message), // or ApplicationCommandType.User

  guildOnly: true,

  async execute(client, interaction) {
    const message = interaction.targetMessage; // interaction.targetUser for User menus
    await interaction.reply({ content: `Reported a message from ${message.author.tag}.`, flags: MessageFlags.Ephemeral });
  },
};
```

They are registered together with slash commands, and the same rules apply. A slash command and a context menu may share a name.

### Subcommands

A folder inside a command category is one slash command, and each file in it is one subcommand:

```text
src/commands/support/ticket/
├── _command.js        # /ticket itself: name, description and rules for every subcommand
├── open.js            # /ticket open
├── close.js           # /ticket close
└── admin/
    ├── _group.js      # the "admin" group
    └── reset.js       # /ticket admin reset
```

```js
// src/commands/support/ticket/_command.js
import { SlashCommandBuilder } from "discord.js";

export default {
  data: new SlashCommandBuilder().setName("ticket").setDescription("Support tickets"),
  guildOnly: true, // rules here apply to every subcommand
};
```

```js
// src/commands/support/ticket/open.js
import { SlashCommandSubcommandBuilder } from "discord.js";

export default {
  data: new SlashCommandSubcommandBuilder()
    .setName("open")
    .setDescription("Open a ticket")
    .addStringOption((option) => option.setName("topic").setDescription("What it's about").setRequired(true)),

  cooldown: 60,

  async execute(client, interaction) {
    await interaction.reply(`Ticket opened: ${interaction.options.getString("topic")}`);
  },
};
```

A group (`_group.js`) uses a `SlashCommandSubcommandGroupBuilder`. Rules are checked from the outside in: the command's, then the group's, then the subcommand's, and a cooldown only starts when all of them pass. Subcommands can have `autocomplete` too. `npm run make:subcommand ticket open` creates the files for you.

### Events

Create a file in `src/events/<category>/`. The event's arguments are passed to `execute`, followed by the client.

```js
// src/events/guild/guildCreate.js
import { Events } from "discord.js";

export default {
  name: Events.GuildCreate,
  once: false, // true to run only the first time the event fires
  execute(guild, client) {
    console.log(`Joined ${guild.name}`);
  },
};
```

### Components

Buttons, select menus and modals are matched to handlers by their `customId`. Create a file in `src/components/<category>/`:

```js
// src/components/buttons/confirm.js
export default {
  customId: "confirm",
  async execute(interaction) {
    await interaction.update({ content: "Confirmed.", components: [] });
  },
};
```

Any button, select menu or modal created with `.setCustomId("confirm")` is then handled by this file.

**Values in the customId.** To carry data such as a ticket or user ID, put `{placeholders}` in the handler's `customId`. Their values arrive as the second argument of `execute`, and the client as the third:

```js
// src/components/tickets/close.js
export default {
  customId: "ticket:close:{ticketId}",
  userPermissions: ["ManageChannels"], // the same rules as commands work here

  async execute(interaction, { ticketId }, client) {
    await interaction.reply(`Closing ticket ${ticketId}...`);
  },
};

// Somewhere else: new ButtonBuilder().setCustomId(`ticket:close:${ticket.id}`)
```

An exact `customId` wins over a template, and a template with more fixed text wins over a more general one, so `ticket:close:{id}` is chosen over `ticket:{action}:{id}`. For full control, `customId` can also be a regular expression; its named groups become the values. Keep custom IDs within Discord's 100-character limit.

### Translations

Put one YAML file per language in `src/locales/`, named after a Discord locale: `de.yml`, `es-ES.yml`, `pt-BR.yml`, or just the language (`es.yml` covers both `es-ES` and `es-419`). `npm run make:locale de` creates one, prefilled with the framework's texts to translate.

```yaml
# src/locales/de.yml
greeting: "Hallo, {name}!"
tickets:
  opened: "Ticket {id} wurde geöffnet."

# The framework's own texts (same keys as `messages` in config/bot.yml)
messages:
  cooldown: "⏳ Du kannst {command} {retry} wieder benutzen."
```

Use `t` with the interaction, and the user gets the text in their Discord language:

```js
import { t } from "../../bot/i18n.js";

await interaction.reply(t(interaction, "greeting", { name: interaction.user.username }));
await interaction.reply(t(interaction, "tickets.opened", { id: 42 }));
```

A text is looked up in the user's locale (`es-419`), then its language (`es`), then `translations.defaultLocale` (default `en-US`, so put your English texts in `src/locales/en-US.yml` or `en.yml`). The framework's texts fall back to `messages` in `config/bot.yml`. A key that exists nowhere is returned as is, with a warning in the log. Set `translations.useServerLocale: true` to also try the server's language (set by community servers) before the default.

For command names and descriptions, use discord.js's `.setNameLocalizations()` and `.setDescriptionLocalizations()` on the builder; Discord shows those itself.

### Scheduled tasks

Files in `src/tasks/` run on a schedule while the bot is online:

```js
// src/tasks/daily-report.js
export default {
  schedule: "0 9 * * *",        // cron: every day at 09:00
  timezone: "Europe/Berlin",    // optional; default tasks.timezone in config/bot.yml

  async execute(client) {
    const channel = await client.channels.fetch("123456789012345678");
    await channel.send(`Good morning! I'm in ${client.guilds.cache.size} servers.`);
  },
};
```

| Setting | Notes |
|---|---|
| `schedule` | A cron expression (`minute hour day-of-month month day-of-week`, optionally with seconds first). [crontab.guru](https://crontab.guru) helps write them. |
| `every` | Instead of `schedule`: an interval such as `30s`, `5m`, `1h`, `1h30m` or `1d`. |
| `runOnStart` | Also run once as soon as the bot is online. |
| `allShards` | Run on every shard. By default a task runs only on the first shard, so it runs once however many shards you have. |
| `name` | Defaults to the file name. |

A run is skipped if the previous one is still going, and errors are logged without stopping the schedule. Run a task by hand with `await client.tasks.run("daily-report")`. Turn all tasks off with `tasks.enabled: false`. `npm run make:task daily-report -- --cron "0 9 * * *"` creates a task file.

## Database

### Supported databases

| `driver` | Database | Driver package | Settings in `.env` |
|---|---|---|---|
| `d1` | Cloudflare D1 | none (HTTP API) | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, `CLOUDFLARE_API_TOKEN` |
| `sqlite` | SQLite | `better-sqlite3` | none (file path is set in `database.yml`) |
| `mongodb` | MongoDB | `mongoose` | `MONGO_URI`, `MONGO_DB_NAME` |
| `mysql` | MySQL / MariaDB | `mysql2` | `MYSQL_URL` |
| `postgres` | PostgreSQL | `pg` | `POSTGRES_URL` |
| `none` | No database | none | none |

To switch databases, run `npm run setup` again or change `driver` in `config/database.yml`. To test a connection without starting the bot, run `npm run db:check`.

> [!NOTE]
> The Cloudflare D1 API token needs the **D1 Edit** permission. D1 is reached over Cloudflare's HTTP API, so every query is a web request: fine for most bots, but slower than a local database.

### Defining a model

Put models in `src/database/models/`. They are loaded automatically, and their tables or collections are created on startup.

```js
// src/database/models/User.js
import { defineModel } from "../index.js";

export default defineModel("User", {
  userId:   { type: "string", required: true, unique: true },
  username: { type: "string", required: true },
  xp:       { type: "integer", default: 0 },
  roles:    { type: "json", default: () => [] },
});
```

| | |
|---|---|
| **Field types** | `string`, `text`, `number`, `integer`, `boolean`, `date`, `json` |
| **Field options** | `required`, `unique`, `index`, `default` (a value or a function), `length` (strings only) |
| **Built-in fields** | `id` (UUID string), `createdAt`, `updatedAt` |

Adding a field is safe: the missing column is created on the next start. Removing or renaming fields is never done automatically, so existing data is not lost.

### Querying

```js
import User from "../../database/models/User.js";

export default {
  // ...
  async execute(client, interaction) {
    const { record: user } = await User.findOrCreate(
      { userId: interaction.user.id },
      { username: interaction.user.username }
    );

    await User.increment({ userId: user.userId }, "xp", 10);

    const top = await User.find(
      { xp: { gte: 100 } },
      { sort: { xp: "desc" }, limit: 10 }
    );

    await interaction.reply(`You have ${user.xp + 10} XP. Players over 100 XP: ${top.length}`);
  },
};
```

| Method | Returns |
|---|---|
| `create(data)` | The new record |
| `find(where, { sort, limit, offset })` | An array of records |
| `findOne(where)` / `findById(id)` | A record, or `null` |
| `count(where)` | A number |
| `update(where, changes)` | The number of matched records |
| `increment(where, field, by = 1)` | The number of matched records |
| `delete(where)` | The number of deleted records |
| `findOrCreate(where, defaults)` | `{ record, created }` |
| `upsert(where, data)` | The updated or created record |

**Filters.** A plain value matches by equality: `{ userId: "123" }`. Use operators for anything else: `{ xp: { gte: 100, lt: 500 } }` or `{ userId: { in: ["1", "2"] } }`. Available operators: `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `notIn`.

`update` and `delete` require a filter, which guards against changing every record by accident. Pass `{}` when you really do mean every record.

**Other ways in.** Models are also available as `client.db.model("User")`. For queries the API does not cover, `client.db.raw` exposes the underlying client: a knex instance (SQLite, MySQL, PostgreSQL), a mongoose connection (MongoDB), or `{ query(sql, params) }` (D1).

## Docker

The image contains the production dependencies plus **only the database driver selected in `config/database.yml`**. It runs as the non-root `node` user and reads secrets from `.env` at runtime, so they are never baked into the image.

1. Fill in `.env` and `config/database.yml` (for example with `npm run setup`).
2. Build and start the bot:

   ```bash
   docker compose up -d --build
   ```

3. Follow the logs, or stop the bot:

   ```bash
   docker compose logs -f bot
   docker compose down
   ```

Logs are stored in the `logs` volume and a SQLite database file in the `data` volume, so both survive rebuilds. The bot restarts automatically (`restart: unless-stopped`), including when its database isn't reachable yet.

> [!NOTE]
> Changing `driver` in `config/database.yml` needs a rebuild (`docker compose up -d --build`) so the image gets the right driver. To install a specific driver instead, set `DB_DRIVER`: `DB_DRIVER=mysql docker compose build`.

> [!TIP]
> With `NODE_ENV=production`, the logger writes to the log files only. To see logs in `docker compose logs` as well, set `logging.console: true` in `config/bot.yml`.

### Health check

The bot serves `GET http://127.0.0.1:8080/health`. It answers `200` when every shard is connected to Discord, and `503` while it is starting, reconnecting or a shard is down, with details:

```json
{ "healthy": true, "status": "ok", "uptime": 3600, "shards": [{ "ids": [0], "status": "Ready", "ping": 42, "guilds": 120 }] }
```

The Docker image's `HEALTHCHECK` uses it (through `npm run health`), so `docker compose ps` shows the bot as `healthy` or `unhealthy`, and deploys wait for `healthy`. The endpoint listens on `127.0.0.1` only, so it isn't reachable from outside the machine or container. Change `host`, `port` (or `HEALTH_PORT`) and `path` under `health` in `config/bot.yml`; to let an outside monitor reach it, set `host: 0.0.0.0` and publish the port. If the port is taken, the bot logs a warning and keeps running.

### Running a local database in Docker

`docker-compose.yml` also defines MongoDB, MySQL and PostgreSQL services behind profiles. They have no published ports, so only the bot can reach them.

1. Set the database password in `.env`: `POSTGRES_PASSWORD`, or `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD`.
2. Point the connection setting at the **service name** instead of `localhost`:

   ```env
   POSTGRES_URL=postgres://echo:<POSTGRES_PASSWORD>@postgres:5432/echo_bot
   MYSQL_URL=mysql://echo:<MYSQL_PASSWORD>@mysql:3306/echo_bot?allowPublicKeyRetrieval=true
   MONGO_URI=mongodb://mongodb:27017
   ```

3. Start the bot together with the database's profile:

   ```bash
   docker compose --profile postgres up -d --build
   ```

### Without Compose

```bash
docker build -t echo-discord .
docker run -d --name echo-discord --env-file .env \
  -v echo-logs:/app/logs -v echo-data:/app/data echo-discord
```

## CI/CD

GitHub Actions (`.github/workflows/ci-cd.yml`) runs on every pull request and on every push to the branches below. Code only reaches these branches through pull requests (see [Contributing](#contributing)).

| Branch | What happens |
|---|---|
| `dev` (default) | Checks, tests and a Docker build. Nothing is published. |
| `dev-server` | The above, then publishes the `:dev-server` image and deploys it to the **dev-server** environment. |
| `staging` | The above, then publishes the `:staging` image and deploys it to the **staging** environment. |
| `production` | The above, then publishes the `:production` image and deploys it to the **production** environment after a manual approval. If the deploy succeeds and the `version` in `package.json` has no release yet, it publishes `:X.Y.Z`, `:X.Y` and `:latest`, publishes `create-echo-discord@X.Y.Z` to npm, then creates the `release-vX.Y.Z` branch and, from it, the GitHub Release `vX.Y.Z` (marked as the latest release). |
| `LTS` | The above checks, then publishes the `:lts` image. |
| Pull requests | Checks, tests and a Docker build. Nothing is published. |

`.github/workflows/pr-policy.yml` adds the **PR policy** check to every pull request. It fails when a pull request skips a step of the promotion order, or when an `LTS` pull request and the `LTS` label don't go together.

**To release a new version:** raise `version` in `package.json` on `dev`, then promote it through `dev-server` and `staging` to `production`. A version that already has a `release-v` branch is deployed but not released again.

Deploys wait up to 4 minutes for the bot to report `healthy` (every shard connected to Discord) and fail with its recent logs if it doesn't.

**Checks** run on Node.js 22 and 24: a syntax check of every file, `npm audit` of the production dependencies, and a lint of the workflows. **Tests** (`npm test`) run the database suite against Cloudflare D1 (a local mock of its HTTP API), SQLite, and real MongoDB, MySQL and PostgreSQL containers.

Images are published to the GitHub Container Registry as `ghcr.io/devwithpranav/echo-discord`, and every image is also tagged `sha-<commit>`. Dependabot opens weekly pull requests against `dev` for npm packages, GitHub Actions and the Docker base image.

### Setting up deployment

Deploys run `docker compose` on your server over SSH, using `deploy/docker-compose.yml` and the image pinned by its digest. Until an environment's secrets are added, its deploy step is skipped with a warning. A skipped production deploy also skips the npm publish and the release.

**1. Prepare the server** (once per environment):

```bash
# Install Docker (https://docs.docker.com/engine/install/), then:
mkdir -p ~/echo-discord
nano ~/echo-discord/.env     # same format as .env.example
```

The `.env` file stays on the server; CI never sends it. Use a **separate Discord bot token** for `dev-server` and `staging`, so the test bot and the live bot don't answer the same commands.

**2. Create a deploy key** on your computer, and allow it on the server:

```bash
ssh-keygen -t ed25519 -f echo-deploy -N ""
ssh-copy-id -i echo-deploy.pub <user>@<server>
ssh-keyscan -H <server>          # output goes in SSH_KNOWN_HOSTS
```

**3. Add the settings** in GitHub under **Settings → Environments → `dev-server` / `staging` / `production`**:

| Name | Type | Value |
|---|---|---|
| `SSH_HOST` | Secret | Server hostname or IP |
| `SSH_USER` | Secret | SSH user that can run Docker |
| `SSH_PRIVATE_KEY` | Secret | Contents of `echo-deploy` (the private key) |
| `SSH_KNOWN_HOSTS` | Secret | Output of `ssh-keyscan -H <server>` |
| `SSH_PORT` | Secret (optional) | Defaults to `22` |
| `DEPLOY_PATH` | Variable (optional) | Folder in the user's home, defaults to `echo-discord` |

Each environment only accepts deploys from its own branch, and `production` requires your approval before a deploy starts.

### Publishing to npm

The `create-echo-discord` package is built by `npm run create:build` into `dist/create-echo-discord`, and published from CI with [trusted publishing](https://docs.npmjs.com/trusted-publishers), so no npm token is stored in GitHub.

1. On npmjs.com, open **create-echo-discord → Settings → Trusted Publisher** and add GitHub Actions with the owner `DevWithPranav`, the repository `echo-discord` and the workflow `ci-cd.yml`.
2. In GitHub, add the repository variable `NPM_PUBLISH` with the value `true` (**Settings → Secrets and variables → Actions → Variables**).

Until `NPM_PUBLISH` is `true`, the npm step is skipped with a warning, and no release branch or GitHub Release is created.

**Rolling back:** on the server, put an earlier image (for example `ghcr.io/devwithpranav/echo-discord:sha-1a2b3c4`) in `~/echo-discord/image.env`, then run `docker compose --env-file image.env up -d`.

## Logging and Error Handling

**Logging.** Import the shared logger instead of calling `console` directly:

```js
import logger from "../../logger.js";

logger.info("Something happened");
logger.error("Something failed", error);
```

Log entries are written as JSON to daily-rotated files in `logging.directory` (default `logs/`): `app-YYYY-MM-DD.log` for `info` and above, and `error-YYYY-MM-DD.log` for errors only. Files are compressed, a new file starts at 20 MB, and files are kept for 14 days. Outside production, logs are also printed to the console in color. All of this can be changed under `logging` in `config/bot.yml`.

**Error handling.** Errors thrown in commands and components are passed to `src/events/client/errCreate.js`, which:

1. Generates a short reference code for the error.
2. Posts the error, its stack trace and where it happened to the `logging.channels.errors` channel (`BOT_ERROR_LOG_CHANNEL`), if set.
3. Replies to the user with the same code so they can quote it when they ask for help. The reply's texts, color, visibility and support button are set under `errors` and `messages.error` in `config/bot.yml`.

Unhandled promise rejections and uncaught exceptions are also logged at the process level.

## Scripts

| Command | Description |
|---|---|
| `npm start` | Start the bot through the sharding manager. |
| `npm run start:dev` | Development mode: one process, `development` settings, restarts on file changes. |
| `npm run make:<kind> <name>` | Create a command, context menu, component, event or model. See [Generating files](#generating-files). |
| `npm test` | Run the tests: bot config, command rules and routing, command registration, generators and the database adapters. SQLite and D1 need `better-sqlite3`; set `TEST_MONGO_URI`, `TEST_MYSQL_URL` or `TEST_POSTGRES_URL` to include those databases. |
| `npm run commands:deploy` | Register slash commands with Discord now, even if they haven't changed. Add `-- --clear-global` to remove old global commands after switching to `scope: guild`. |
| `npm run setup` | Interactive setup for credentials and the database. |
| `npm run db:check` | Test the database connection without starting the bot. |
| `npm run health` | Ask the running bot whether it is connected to Discord (exit code 0 or 1). |

## Project Structure

```text
echo-discord/
├── .github/
│   ├── workflows/            # ci-cd.yml (pipeline), deploy.yml (SSH deploy)
│   └── dependabot.yml
├── config/
│   ├── bot.yml               # Bot behavior: client, presence, commands, errors, texts, logging, sharding, paths
│   └── database.yml          # Database selection and connection settings
├── deploy/
│   └── docker-compose.yml    # Compose file used on the server by CD
├── src/
│   ├── bot/
│   │   ├── botClientOptions.js   # Discord client built from config/bot.yml
│   │   ├── config.js             # Loads and validates config/bot.yml (botConfig)
│   │   ├── guards.js             # Command rules: cooldowns, permissions, guildOnly, ownerOnly
│   │   ├── health.js             # Health endpoint
│   │   ├── i18n.js               # Translations: t()
│   │   ├── loadHandlers.js       # Imports everything in handlers/
│   │   ├── registry.js           # Command keys and customId matching for components
│   │   ├── reply.js              # respond(): reply, edit or follow up, whatever the state
│   │   └── tasks.js              # Scheduled task runner (client.tasks)
│   ├── commands/<category>/      # Slash commands
│   ├── components/<category>/    # Buttons, select menus, modals
│   ├── database/
│   │   ├── adapters/             # SQL (knex) and MongoDB adapters
│   │   ├── drivers/              # Cloudflare D1 HTTP driver
│   │   ├── models/               # Your models
│   │   ├── check.js              # npm run db:check
│   │   └── index.js              # defineModel(), db, connectDatabase()
│   ├── events/<category>/        # Discord event listeners
│   ├── generators/               # npm run make:* (templates.js holds the file templates)
│   ├── handlers/loaders/         # Command, event, component and task loaders; command deployment
│   ├── locales/                  # Your translations (<locale>.yml), if any
│   ├── setup/                    # npm run setup; installDriver.js (used by the Dockerfile)
│   ├── bot.js                    # Bot process (one per shard)
│   ├── dev.js                    # npm run start:dev: watches files and restarts the bot
│   ├── healthcheck.js            # npm run health (the Docker HEALTHCHECK)
│   ├── logger.js                 # Winston logger
│   ├── tasks/                    # Your scheduled tasks, if any
│   └── shard.js                  # Entry point: sharding manager
├── test/                     # npm test: bot/ (framework), database/ (all five databases)
├── .dockerignore
├── .env.example              # Template for .env
├── Dockerfile                # Production image
├── docker-compose.yml        # Bot and optional local databases
├── LICENSE
└── package.json
```

The `logs/` and `data/` (SQLite) directories are created at runtime and ignored by git.

## Contributing

Contributions are welcome. For large changes, open an issue first so the approach can be discussed before you put time into it.

### Branches

| Branch | Purpose |
|---|---|
| `dev` | Default branch. All new work is merged here. |
| `dev-server` | Running on the development server. |
| `staging` | Release candidate, tested before production. |
| `production` | Live version. |
| `release-vX.Y.Z` | Created automatically for each version published to npm. Read-only. |
| `LTS` | Long-term support fixes. |

No one pushes to these branches directly; every change arrives through a pull request, and the checks must pass before it can be merged.

### Making a change

1. Create a branch from `dev`: `git checkout -b feat/my-feature dev` (use `fix/` for bug fixes and `patch/` for small corrections). Contributors outside the project fork the repository first.
2. Commit your changes with a clear message and push the branch.
3. Open a pull request into `dev` that describes what you changed and why.

### Promoting a release

Maintainers move code forward one step at a time, each through a pull request: `dev` → `dev-server` → `staging` → `production`. Use a merge commit (not squash) for these pull requests, so the branches keep the same history. The release branch and npm package are created by CI after the production deploy.

### LTS fixes

Open a pull request into `LTS` and add the `LTS` label. A pull request into `LTS` without the label, or with the label but another target, fails the **PR policy** check.

## Reporting Issues

Report bugs and request features through [GitHub Issues](https://github.com/DevWithPranav/echo-discord/issues). For bug reports, include:

- What you expected to happen, and what happened instead
- Steps to reproduce the problem
- Relevant log output or screenshots, **with tokens and other secrets removed**
- Your Node.js version, operating system and database driver

## License

Distributed under the MIT License. See [LICENSE](LICENSE) for details.
