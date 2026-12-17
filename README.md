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
- [Usage](#usage)
  - [Slash Commands](#slash-commands)
  - [Events](#events)
  - [Components](#components)
- [Database](#database)
- [Docker](#docker)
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
- **One database API, many backends.** Define a model once and use the same `create` / `find` / `update` / `delete` calls on Cloudflare D1, SQLite, MongoDB, MySQL/MariaDB or PostgreSQL. Tables and columns are created on startup.
- **Interactive setup.** `npm run setup` collects your credentials, configures the database and installs only the driver you need.
- **Structured logging.** Winston-based logging with daily-rotated, compressed log files and colored console output in development.
- **Centralized error handling.** Errors are reported to a Discord channel with a reference code, and users get a friendly message with the same code.
- **Permission checks.** Commands can declare the bot permissions they need, and the bot checks them before running the command.
- **Graceful shutdown.** On `SIGINT` / `SIGTERM` the bot disconnects from Discord and closes the database connection.

## Requirements

- [Node.js](https://nodejs.org) 20.19.0 or later
- A Discord application with a bot user ([Discord Developer Portal](https://discord.com/developers/applications))
- A database account or server, unless you use SQLite or run without a database

## Quick Start

**1. Clone the repository and install dependencies.**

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

**3. Enable privileged intents.**

In the Developer Portal, open your application's **Bot** page and enable the **Presence**, **Server Members** and **Message Content** intents. The bot cannot log in without them.

**4. Start the bot.**

```bash
npm start
```

On startup the bot connects to the database, creates any missing tables or columns, loads all handlers, registers slash commands with Discord and logs in.

## Configuration

Configuration lives in two files:

| File | Purpose |
|---|---|
| `.env` | Secrets and runtime settings. Never commit this file. |
| `config/database.yml` | Which database to use and how to connect. Refers to secrets in `.env` with `${NAME}` placeholders. |

`npm run setup` writes both files for you. To configure by hand, copy `.env.example` to `.env` and edit the values.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `BOT_TOKEN` | Yes | Bot token from the Developer Portal. Regenerate it immediately if it leaks. |
| `DISCORD_ID` | Yes | Application ID, used to register slash commands. |
| `NODE_ENV` | No | `development` (default) or `production`. Production disables console logging and lowers the default log level to `info`. |
| `BOT_ERROR_LOG_CHANNEL` | No | Channel ID where error reports are posted. |
| `DB_LOG_CHANNEL_ID` | No | Channel ID where the database connection status is posted at startup. |
| `DISCORD_STATUS` | No | Comma-separated list of status messages; the bot picks one at random each interval. |
| `STATUS_UPDATE_INTERVAL` | No | Milliseconds between status changes. Default: `3600000` (1 hour). |
| `LOG_LEVEL` | No | `error`, `warn`, `info` or `debug`. Default: `debug` in development, `info` in production. |
| `LOG_PATH` | No | Directory for log files. Default: `./logs`. |
| `SERVICE_NAME` | No | Service name attached to every log entry. |
| `DATABASE_CONFIG` | No | Path to an alternative database config file. Default: `config/database.yml`. |

Database credentials (`MONGO_URI`, `POSTGRES_URL`, and so on) are listed under [Supported databases](#supported-databases).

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

  // Optional: permissions the bot needs (names from PermissionsBitField.Flags)
  requiredPermissions: ["SendMessages"],

  async execute(client, interaction) {
    await interaction.reply(`Hello, ${interaction.user.username}!`);
  },
};
```

Commands are registered globally with Discord every time the bot starts. Errors thrown from `execute` are caught and sent to the central error handler.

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
> Keep `NODE_ENV=development` in `.env` if you want full logs in `docker compose logs`. With `NODE_ENV=production`, the logger writes to the log files only.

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

GitHub Actions (`.github/workflows/ci-cd.yml`) runs on every push to the branches below and on every pull request.

| Branch | What happens |
|---|---|
| `dev` (default) | Checks, tests and a Docker build. Nothing is published. |
| `dev-server` | The above, then publishes the `:dev-server` image and deploys it to the **dev-server** environment. |
| `production` | The above, then publishes the `:production` image and deploys it to the **production** environment after a manual approval. |
| `release` | The above, then publishes `:X.Y.Z`, `:X.Y` and `:latest` and creates the GitHub Release `vX.Y.Z` from the `version` in `package.json`. |
| `lts` | The above, then publishes the `:lts` image. |
| Pull requests | Checks, tests and a Docker build. Nothing is published. |

**Checks** run on Node.js 22 and 24: a syntax check of every file, `npm audit` of the production dependencies, and a lint of the workflows. **Tests** (`npm test`) run the database suite against Cloudflare D1 (a local mock of its HTTP API), SQLite, and real MongoDB, MySQL and PostgreSQL containers.

Images are published to the GitHub Container Registry as `ghcr.io/devwithpranav/echo-discord`, and every image is also tagged `sha-<commit>`. Dependabot opens weekly pull requests against `dev` for npm packages, GitHub Actions and the Docker base image.

> [!NOTE]
> To publish a new release, bump `version` in `package.json` and push to `release`. If that version has already been released, the image is still built and tested, but no new release is created.

### Setting up deployment

Deploys run `docker compose` on your server over SSH, using `deploy/docker-compose.yml` and the image pinned by its digest. Until an environment's secrets are added, its deploy step is skipped with a warning.

**1. Prepare the server** (once per environment):

```bash
# Install Docker (https://docs.docker.com/engine/install/), then:
mkdir -p ~/echo-discord
nano ~/echo-discord/.env     # same format as .env.example
```

The `.env` file stays on the server; CI never sends it. Use a **separate Discord bot token** for `dev-server`, so the test bot and the live bot don't answer the same commands.

**2. Create a deploy key** on your computer, and allow it on the server:

```bash
ssh-keygen -t ed25519 -f echo-deploy -N ""
ssh-copy-id -i echo-deploy.pub <user>@<server>
ssh-keyscan -H <server>          # output goes in SSH_KNOWN_HOSTS
```

**3. Add the settings** in GitHub under **Settings → Environments → `dev-server` / `production`**:

| Name | Type | Value |
|---|---|---|
| `SSH_HOST` | Secret | Server hostname or IP |
| `SSH_USER` | Secret | SSH user that can run Docker |
| `SSH_PRIVATE_KEY` | Secret | Contents of `echo-deploy` (the private key) |
| `SSH_KNOWN_HOSTS` | Secret | Output of `ssh-keyscan -H <server>` |
| `SSH_PORT` | Secret (optional) | Defaults to `22` |
| `DEPLOY_PATH` | Variable (optional) | Folder in the user's home, defaults to `echo-discord` |

Each environment only accepts deploys from its own branch, and `production` requires your approval before a deploy starts.

**Rolling back:** on the server, put an earlier image (for example `ghcr.io/devwithpranav/echo-discord:sha-1a2b3c4`) in `~/echo-discord/image.env`, then run `docker compose --env-file image.env up -d`.

## Logging and Error Handling

**Logging.** Import the shared logger instead of calling `console` directly:

```js
import logger from "../../logger.js";

logger.info("Something happened");
logger.error("Something failed", error);
```

Log entries are written as JSON to daily-rotated files in `LOG_PATH`: `app-YYYY-MM-DD.log` for `info` and above, and `error-YYYY-MM-DD.log` for errors only. Files are compressed and kept for 14 days. Outside production, logs are also printed to the console in color.

**Error handling.** Errors thrown in commands and components are passed to `src/events/client/errCreate.js`, which:

1. Generates a short reference code for the error.
2. Posts the error, its stack trace and where it happened to `BOT_ERROR_LOG_CHANNEL`, if set.
3. Replies to the user with the same code so they can quote it when they ask for help.

Unhandled promise rejections and uncaught exceptions are also logged at the process level.

## Scripts

| Command | Description |
|---|---|
| `npm start` | Start the bot through the sharding manager. |
| `npm test` | Run the database tests. SQLite and D1 need `better-sqlite3`; set `TEST_MONGO_URI`, `TEST_MYSQL_URL` or `TEST_POSTGRES_URL` to include those databases. |
| `npm run setup` | Interactive setup for credentials and the database. |
| `npm run db:check` | Test the database connection without starting the bot. |

## Project Structure

```text
echo-discord/
├── .github/
│   ├── workflows/            # ci-cd.yml (pipeline), deploy.yml (SSH deploy)
│   └── dependabot.yml
├── config/
│   └── database.yml          # Database selection and connection settings
├── deploy/
│   └── docker-compose.yml    # Compose file used on the server by CD
├── src/
│   ├── bot/
│   │   ├── botClientOptions.js   # Discord client: intents, partials
│   │   └── loadHandlers.js       # Imports everything in handlers/
│   ├── commands/<category>/      # Slash commands
│   ├── components/<category>/    # Buttons, select menus, modals
│   ├── database/
│   │   ├── adapters/             # SQL (knex) and MongoDB adapters
│   │   ├── drivers/              # Cloudflare D1 HTTP driver
│   │   ├── models/               # Your models
│   │   ├── check.js              # npm run db:check
│   │   └── index.js              # defineModel(), db, connectDatabase()
│   ├── events/<category>/        # Discord event listeners
│   ├── handlers/loaders/         # Command, event and component loaders; command deployment
│   ├── setup/                    # npm run setup; installDriver.js (used by the Dockerfile)
│   ├── bot.js                    # Bot process (one per shard)
│   ├── logger.js                 # Winston logger
│   └── shard.js                  # Entry point: sharding manager
├── test/database/            # Database test suite (npm test)
├── .dockerignore
├── .env.example              # Template for .env
├── Dockerfile                # Production image
├── docker-compose.yml        # Bot and optional local databases
├── LICENSE
└── package.json
```

The `logs/` and `data/` (SQLite) directories are created at runtime and ignored by git.

## Contributing

Contributions are welcome.

1. Fork the repository.
2. Create a branch for your change: `git checkout -b feature/my-feature`
3. Commit your changes with a clear message.
4. Push the branch to your fork: `git push origin feature/my-feature`
5. Open a pull request that describes what you changed and why.

For large changes, open an issue first so the approach can be discussed before you put time into it.

## Reporting Issues

Report bugs and request features through [GitHub Issues](https://github.com/DevWithPranav/echo-discord/issues). For bug reports, include:

- What you expected to happen, and what happened instead
- Steps to reproduce the problem
- Relevant log output or screenshots, **with tokens and other secrets removed**
- Your Node.js version, operating system and database driver

## License

Distributed under the MIT License. See [LICENSE](LICENSE) for details.
