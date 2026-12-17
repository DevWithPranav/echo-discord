import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { describe, it, after } from "node:test";
import { loadBotConfig, formatMessage, DEFAULT_BOT_CONFIG_PATH, DEFAULT_MESSAGES } from "../../src/bot/config.js";
import { PROJECT_ROOT } from "../../src/database/config.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "echo-bot-config-"));
let counter = 0;
const write = (yaml) => {
  const file = path.join(tmp, `bot-${counter++}.yml`);
  fs.writeFileSync(file, yaml);
  return file;
};
const load = (yaml) => loadBotConfig(write(yaml));

/** Runs fn with some env vars set (or removed with undefined), then restores them. */
const withEnv = (vars, fn) => {
  const saved = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

describe("config/bot.yml", () => {
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("ships with framework-friendly defaults", () => {
    const config = withEnv(
      { NODE_ENV: undefined, LOG_LEVEL: undefined, LOG_PATH: undefined, SERVICE_NAME: undefined, DEV_GUILD_ID: undefined,
        BOT_ERROR_LOG_CHANNEL: undefined, DB_LOG_CHANNEL_ID: undefined, BOT_OWNER_IDS: undefined },
      () => {
        // The shipped file and a missing file must mean the same thing.
        const { path: shippedPath, ...shipped } = loadBotConfig(DEFAULT_BOT_CONFIG_PATH, { devMode: false });
        const { path: missingPath, ...defaults } = loadBotConfig(path.join(tmp, "missing.yml"), { devMode: false });
        assert.deepEqual(shipped, defaults);
        return shipped;
      }
    );

    assert.deepEqual(config.client.intents, ["Guilds"]);
    assert.deepEqual(config.client.partials, []);
    assert.deepEqual(config.client.allowedMentions, { parse: ["users"], repliedUser: true });
    assert.deepEqual(config.presence, { status: "online", activities: [], interval: 3600, order: "random" });
    assert.deepEqual(config.commands, { scope: "global", guildIds: [], autoDeploy: true, defaultCooldown: 0 });
    assert.deepEqual(config.ownerIds, []);
    assert.equal(config.errors.supportUrl, "");
    assert.equal(config.errors.ephemeral, true);
    assert.deepEqual(config.messages, DEFAULT_MESSAGES);
    assert.equal(config.logging.level, "debug");
    assert.equal(config.logging.console, true);
    assert.equal(config.logging.directory, path.join(PROJECT_ROOT, "logs"));
    assert.deepEqual(config.logging.channels, { errors: "", database: "" });
    assert.deepEqual(config.sharding, { enabled: true, totalShards: "auto", respawn: true, spawnDelay: 5.5, spawnTimeout: 30 });
    assert.equal(config.paths.commands, path.join(PROJECT_ROOT, "src", "commands"));
    assert.equal(config.paths.models, path.join(PROJECT_ROOT, "src", "database", "models"));
    assert.ok(Object.isFrozen(config.client.intents) && Object.isFrozen(config.messages.error), "config is read-only");
  });

  it("accepts privileged intents, partials, mentions and cache limits", () => {
    const config = load(
      "client:\n  intents: [Guilds, GuildMembers, MessageContent]\n  partials: [Channel, Message]\n" +
        "  allowedMentions: { parse: [users, roles], repliedUser: false }\n  cacheLimits: { MessageManager: 50 }\n"
    );
    assert.deepEqual(config.client.intents, ["Guilds", "GuildMembers", "MessageContent"]);
    assert.deepEqual(config.client.partials, ["Channel", "Message"]);
    assert.deepEqual(config.client.allowedMentions, { parse: ["users", "roles"], repliedUser: false });
    assert.deepEqual(config.client.cacheLimits, { MessageManager: 50 });
  });

  it("rejects bad client settings, including enum numbers", () => {
    assert.throws(() => load("client:\n  intents: [Guilds, GuildMessage]\n"), /unknown intent\(s\) GuildMessage/);
    assert.throws(() => load("client:\n  intents: ['1']\n"), /unknown intent/);
    assert.throws(() => load("client:\n  partials: [Channels]\n"), /unknown partial\(s\) Channels/);
    assert.throws(() => load("client:\n  intents: Guilds\n"), /must be a list/);
    assert.throws(() => load("client:\n  allowedMentions: { parse: [here] }\n"), /unknown mention type/);
    assert.throws(() => load("client:\n  cacheLimits: { Messages: 5 }\n"), /cache manager name/);
    assert.throws(() => load("client:\n  cacheLimits: { MessageManager: -1 }\n"), /whole number/);
  });

  it("reads presence activities, with plain lines as custom statuses", () => {
    const config = load(
      "presence:\n  status: IDLE\n  interval: 60\n  order: sequential\n  activities:\n" +
        '    - "Helping out"\n    - { type: watching, name: "for /help" }\n' +
        "    - { type: Streaming, name: Live, url: 'https://twitch.tv/example' }\n"
    );
    assert.equal(config.presence.status, "idle");
    assert.equal(config.presence.interval, 60);
    assert.equal(config.presence.order, "sequential");
    assert.deepEqual(config.presence.activities, [
      { type: "Custom", name: "Helping out" },
      { type: "Watching", name: "for /help" },
      { type: "Streaming", name: "Live", url: "https://twitch.tv/example" },
    ]);
  });

  it("rejects bad presence settings", () => {
    assert.throws(() => load("presence:\n  status: busy\n"), /presence.status must be one of/);
    assert.throws(() => load("presence:\n  interval: 5\n"), /at least 15/);
    assert.throws(() => load("presence:\n  activities:\n    - { type: Dancing, name: x }\n"), /activities\[0\]\.type/);
    assert.throws(() => load("presence:\n  activities:\n    - { type: Playing }\n"), /activities\[0\]\.name must be set/);
    assert.throws(() => load("presence:\n  activities:\n    - { type: Playing, name: x, url: 'https://a.b' }\n"), /only works with type Streaming/);
  });

  it("validates command registration settings", () => {
    assert.throws(() => load("commands:\n  scope: everywhere\n"), /commands.scope must be one of global, guild/);
    assert.throws(() => load("commands:\n  scope: guild\n"), /DEV_GUILD_ID/);
    assert.throws(() => load("commands:\n  scope: guild\n  guildIds: ['123']\n"), /server IDs/);
    assert.throws(() => load("commands:\n  autoDeploy: maybe\n"), /true or false/);
    assert.equal(load("commands:\n  autoDeploy: 'false'\n").commands.autoDeploy, false);
    assert.equal(load("commands:\n  defaultCooldown: 2.5\n").commands.defaultCooldown, 2.5);
    assert.throws(() => load("commands:\n  defaultCooldown: -1\n"), /defaultCooldown/);
  });

  it("reads owner IDs, including several comma-separated ones from .env", () => {
    const file = write('ownerIds:\n  - "${TEST_OWNERS}"\n  - "300000000000000003"\n');
    withEnv({ TEST_OWNERS: "100000000000000001, 200000000000000002,100000000000000001" }, () => {
      assert.deepEqual(loadBotConfig(file).ownerIds, ["100000000000000001", "200000000000000002", "300000000000000003"]);
    });
    assert.throws(() => load("ownerIds: [me]\n"), /ownerIds must be user IDs/);
  });

  it("reads guild IDs from .env placeholders and ignores unset ones", () => {
    const file = write('commands:\n  scope: guild\n  guildIds: ["${TEST_GUILD_A}", "${TEST_GUILD_UNSET}"]\n');
    withEnv({ TEST_GUILD_A: "123456789012345678" }, () => {
      assert.deepEqual(loadBotConfig(file).commands.guildIds, ["123456789012345678"]);
    });
  });

  it("validates error settings", () => {
    const config = load("errors:\n  supportUrl: https://discord.gg/example\n  ephemeral: false\n  color: '#00ff00'\n  codeLength: 6\n");
    assert.equal(config.errors.supportUrl, "https://discord.gg/example");
    assert.equal(config.errors.ephemeral, false);
    assert.equal(config.errors.color, 0x00ff00);
    assert.equal(config.errors.codeLength, 6);
    assert.equal(load("errors:\n  color: Blurple\n").errors.color, 0x5865f2);
    assert.equal(load("errors:\n  color: 0xff0000\n").errors.color, 0xff0000);

    assert.throws(() => load("errors:\n  supportUrl: discord.gg/abc\n"), /http\(s\) link/);
    assert.throws(() => load("errors:\n  color: Reddish\n"), /errors.color must be a hex color/);
    assert.throws(() => load("errors:\n  codeLength: 2\n"), /at least 4/);
  });

  it("merges custom messages over the defaults and fills placeholders", () => {
    const config = load('messages:\n  commandNotFound: "No `{command}` here"\n  error:\n    title: Oops\n');
    assert.equal(config.messages.commandNotFound, "No `{command}` here");
    assert.equal(config.messages.error.title, "Oops");
    assert.equal(config.messages.error.description, DEFAULT_MESSAGES.error.description);
    assert.equal(formatMessage(config.messages.commandNotFound, { command: "ping" }), "No `ping` here");
    assert.equal(formatMessage("{a} and {unknown}", { a: 1 }), "1 and {unknown}");

    assert.throws(() => load("messages:\n  comandNotFound: x\n"), /messages.comandNotFound is not a known message/);
    assert.throws(() => load("messages:\n  error:\n    titel: x\n"), /messages.error.titel is not a known message/);
    assert.throws(() => load('messages:\n  commandNotFound: "  "\n'), /must not be empty/);
  });

  it("reads logging settings from the file and .env", () => {
    const config = withEnv({ NODE_ENV: "production", LOG_LEVEL: undefined, LOG_PATH: "custom-logs" }, () =>
      loadBotConfig(DEFAULT_BOT_CONFIG_PATH)
    );
    assert.equal(config.logging.level, "info", "auto level is info in production");
    assert.equal(config.logging.console, false, "auto console is off in production");
    assert.equal(config.logging.directory, path.join(PROJECT_ROOT, "custom-logs"));

    const custom = load(
      "logging:\n  level: warn\n  console: true\n  files: { enabled: false, maxSize: 5M, maxDays: 3 }\n" +
        "  channels: { errors: '123456789012345678' }\n"
    );
    assert.equal(custom.logging.level, "warn");
    assert.equal(custom.logging.console, true);
    assert.deepEqual(custom.logging.files, { enabled: false, maxSize: "5m", maxDays: 3 });
    assert.equal(custom.logging.channels.errors, "123456789012345678");

    assert.throws(() => load("logging:\n  level: loud\n"), /logging.level must be one of/);
    assert.throws(() => load("logging:\n  files: { maxSize: big }\n"), /maxSize/);
    assert.throws(() => load("logging:\n  channels: { errors: general }\n"), /channel ID/);
  });

  it("validates sharding settings", () => {
    const config = load("sharding:\n  enabled: false\n  totalShards: 4\n  respawn: false\n  spawnDelay: 0\n  spawnTimeout: -1\n");
    assert.deepEqual(config.sharding, { enabled: false, totalShards: 4, respawn: false, spawnDelay: 0, spawnTimeout: -1 });
    assert.throws(() => load("sharding:\n  totalShards: 0\n"), /totalShards/);
    assert.throws(() => load("sharding:\n  totalShards: many\n"), /totalShards/);
    assert.throws(() => load("sharding:\n  spawnTimeout: 0\n"), /spawnTimeout/);
  });

  it("resolves folders from the project root", () => {
    const config = load("paths:\n  commands: bot/commands\n");
    assert.equal(config.paths.commands, path.join(PROJECT_ROOT, "bot", "commands"));
    assert.equal(config.paths.events, path.join(PROJECT_ROOT, "src", "events"));
  });

  it("applies the development section only in dev mode", () => {
    const file = write(
      "presence:\n  status: online\n  activities: [Live]\nlogging:\n  level: info\n  console: false\n" +
        "development:\n  presence:\n    status: idle\n  logging:\n    level: debug\n"
    );
    const normal = loadBotConfig(file, { devMode: false });
    assert.equal(normal.devMode, false);
    assert.equal(normal.presence.status, "online");
    assert.equal(normal.logging.level, "info");

    const dev = loadBotConfig(file, { devMode: true });
    assert.equal(dev.devMode, true);
    assert.equal(dev.presence.status, "idle");
    assert.deepEqual(dev.presence.activities, [{ type: "Custom", name: "Live" }], "groups are merged, not replaced");
    assert.equal(dev.logging.level, "debug");
    assert.equal(dev.logging.console, false);

    assert.throws(() => load("development: true\n"), /development must be a group of settings/);
    assert.throws(() => load("development:\n  development: {}\n"), /another development section/);
    assert.throws(() => loadBotConfig(write("development:\n  presence:\n    status: busy\n"), { devMode: true }), /presence.status/);
  });

  it("falls back to global commands in dev mode when no test server is set", () => {
    withEnv({ DEV_GUILD_ID: undefined }, () => {
      const shipped = loadBotConfig(DEFAULT_BOT_CONFIG_PATH, { devMode: true });
      assert.equal(shipped.commands.scope, "global");
      assert.match(shipped.warnings[0], /DEV_GUILD_ID/);
      assert.deepEqual(loadBotConfig(DEFAULT_BOT_CONFIG_PATH, { devMode: false }).warnings, []);
    });
    withEnv({ DEV_GUILD_ID: "123456789012345678" }, () => {
      const shipped = loadBotConfig(DEFAULT_BOT_CONFIG_PATH, { devMode: true });
      assert.equal(shipped.commands.scope, "guild");
      assert.deepEqual(shipped.commands.guildIds, ["123456789012345678"]);
      assert.deepEqual(shipped.warnings, []);
      assert.equal(loadBotConfig(DEFAULT_BOT_CONFIG_PATH, { devMode: false }).commands.scope, "global", "production is unchanged");
    });
  });

  it("explains files that aren't settings", () => {
    assert.throws(() => load("- a\n- b\n"), /must contain settings/);
    assert.throws(() => load("presence: online\n"), /presence must be a group of settings/);
  });
});
