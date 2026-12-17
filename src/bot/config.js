import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import dotenv from "dotenv";
import { ActivityType, Colors, GatewayIntentBits, Locale, Partials, resolveColor } from "discord.js";
import { interpolateEnv, PROJECT_ROOT } from "../database/config.js";

// This module is imported (and reads ${…} values) before bot.js runs its own dotenv.config().
dotenv.config({ quiet: true });

export const DEFAULT_BOT_CONFIG_PATH = path.join(PROJECT_ROOT, "config", "bot.yml");

/** Intents that must be switched on in the Developer Portal before the bot may use them. */
export const PRIVILEGED_INTENTS = Object.freeze(["GuildMembers", "GuildPresences", "MessageContent"]);

// discord.js enums are numeric TypeScript enums (they also map numbers back to names), so keep names only.
const enumNames = (enumObject) => Object.keys(enumObject).filter((key) => typeof enumObject[key] === "number");
const INTENT_NAMES = enumNames(GatewayIntentBits);
const PARTIAL_NAMES = enumNames(Partials);
const ACTIVITY_TYPES = enumNames(ActivityType);
const LOCALES = [...new Set(Object.values(Locale).flatMap((locale) => [locale, locale.split("-")[0]]))];
const SNOWFLAKE = /^\d{17,20}$/;
const HTTP_URL = /^https?:\/\/\S+$/;

const STATUSES = ["online", "idle", "dnd", "invisible"];
const LOG_LEVELS = ["error", "warn", "info", "http", "verbose", "debug", "silly"];
const MENTION_TYPES = ["users", "roles", "everyone"];
const MIN_PRESENCE_INTERVAL = 15; // seconds; Discord rate-limits presence updates

/** User-facing texts. Placeholders in {braces} are filled in when the message is sent. */
export const DEFAULT_MESSAGES = Object.freeze({
  commandNotFound: "🚫 Command `{command}` not found.",
  componentNotFound: "🔍 {type} `{id}` not found.",
  botMissingPermissions: "❗ I'm missing these permissions here: `{permissions}`.",
  userMissingPermissions: "🔒 You need these permissions to use {command}: `{permissions}`.",
  cooldown: "⏳ You can use {command} again {retry}.",
  guildOnly: "🏠 {command} only works in a server.",
  ownerOnly: "⛔ {command} is only for the bot's owners.",
  error: Object.freeze({
    title: "❗ Command Failed",
    description: "There was an error executing this command.",
    codeLabel: "🧾 Error Code",
    helpLabel: "📩 What to do?",
    help: "Share this code with the bot's developers.",
    helpWithSupport: "Contact support using the button below and share this code.",
    supportButton: "🛠️ Support",
  }),
});

/** Set by `npm run start:dev` (src/dev.js) for the bot process it runs. */
export const DEV_MODE_ENV = "ECHO_DEV_MODE";

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** Merges overrides into base: groups are merged setting by setting, anything else is replaced. */
function mergeSettings(base, overrides) {
  const result = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    result[key] = isPlainObject(value) && isPlainObject(base[key]) ? mergeSettings(base[key], value) : value;
  }
  return result;
}

/** Replaces {name} placeholders with values; unknown placeholders are left as they are. */
export function formatMessage(template, values = {}) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}

const deepFreeze = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

/**
 * Reads config/bot.yml (or $BOT_CONFIG). A missing file or a missing setting means "use the default".
 * Every value is validated here, so a typo fails at startup with the name of the setting.
 * In dev mode (npm run start:dev) the `development` section is applied on top of the rest.
 */
export function loadBotConfig(
  configPath = process.env.BOT_CONFIG || DEFAULT_BOT_CONFIG_PATH,
  { devMode = process.env[DEV_MODE_ENV] === "1" } = {}
) {
  const relative = path.relative(PROJECT_ROOT, configPath);
  const shown = relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : configPath;
  const fail = (message) => new Error(`${shown}: ${message}`);

  let raw = {};
  if (fs.existsSync(configPath)) {
    try {
      raw = YAML.parse(fs.readFileSync(configPath, "utf8")) ?? {};
    } catch (err) {
      throw fail(`could not be read: ${err.message}`);
    }
  }
  raw = interpolateEnv(raw);
  if (!isPlainObject(raw)) throw fail("must contain settings (key: value), not a list.");

  const { development, ...baseSettings } = raw;
  if (development !== undefined && development !== null && !isPlainObject(development)) {
    throw fail("development must be a group of settings.");
  }
  if (isPlainObject(development) && "development" in development) throw fail("development can't contain another development section.");
  raw = devMode && development ? mergeSettings(baseSettings, development) : baseSettings;
  const warnings = [];

  // ── value readers ─────────────────────────────────────────────
  const section = (value, field) => {
    if (value === undefined || value === null) return {};
    if (typeof value !== "object" || Array.isArray(value)) throw fail(`${field} must be a group of settings.`);
    return value;
  };
  const text = (value, field, fallback) => {
    if (value === undefined || value === null) return fallback;
    if (typeof value === "object") throw fail(`${field} must be text.`);
    return String(value);
  };
  const flag = (value, field, fallback) => {
    if (value === undefined || value === null || value === "") return fallback;
    if (typeof value === "boolean") return value;
    const lower = String(value).trim().toLowerCase();
    if (["true", "yes", "on", "1"].includes(lower)) return true;
    if (["false", "no", "off", "0"].includes(lower)) return false;
    throw fail(`${field} must be true or false (got "${value}").`);
  };
  const number = (value, field, fallback, { min = -Infinity, integer = false, allow = [] } = {}) => {
    if (value === undefined || value === null || value === "") return fallback;
    const parsed = Number(value);
    if (allow.includes(parsed)) return parsed;
    if (!Number.isFinite(parsed) || (integer && !Number.isInteger(parsed)) || parsed < min) {
      throw fail(`${field} must be ${integer ? "a whole number" : "a number"} of at least ${min} (got "${value}").`);
    }
    return parsed;
  };
  const choice = (value, field, options, fallback) => {
    if (value === undefined || value === null || value === "") return fallback;
    const match = options.find((option) => option.toLowerCase() === String(value).trim().toLowerCase());
    if (!match) throw fail(`${field} must be one of ${options.join(", ")} (got "${value}").`);
    return match;
  };
  const list = (value, field, fallback) => {
    if (value === undefined) return fallback;
    if (value === null) return [];
    if (!Array.isArray(value)) throw fail(`${field} must be a list.`);
    return value.map((item) => (item === undefined || item === null ? "" : String(item).trim())).filter(Boolean);
  };
  const names = (value, field, fallback, valid, kind) => {
    const items = list(value, field, fallback);
    const unknown = items.filter((name) => !valid.includes(name));
    if (unknown.length) throw fail(`unknown ${kind}(s) ${unknown.join(", ")} in ${field}. Valid ${kind}s: ${valid.join(", ")}.`);
    return [...new Set(items)];
  };
  const url = (value, field) => {
    const link = text(value, field, "").trim();
    if (link && !HTTP_URL.test(link)) throw fail(`${field} must be an http(s) link (got "${link}").`);
    return link;
  };
  const channelId = (value, field) => {
    const id = text(value, field, "").trim();
    if (id && !SNOWFLAKE.test(id)) throw fail(`${field} must be a channel ID (17–20 digits); got "${id}".`);
    return id;
  };
  const folder = (value, field, fallback) => {
    const dir = text(value, field, fallback).trim() || fallback;
    return path.resolve(PROJECT_ROOT, dir);
  };

  const isProduction = process.env.NODE_ENV === "production";

  // ── client ────────────────────────────────────────────────────
  const client = section(raw.client, "client");
  const mentions = section(client.allowedMentions, "client.allowedMentions");
  const cacheLimits = section(client.cacheLimits, "client.cacheLimits");
  for (const [manager, limit] of Object.entries(cacheLimits)) {
    if (!/^[A-Z]\w*Manager$/.test(manager)) throw fail(`client.cacheLimits.${manager} is not a discord.js cache manager name (e.g. MessageManager).`);
    cacheLimits[manager] = number(limit, `client.cacheLimits.${manager}`, 0, { min: 0, integer: true });
  }

  // ── presence ──────────────────────────────────────────────────
  const presence = section(raw.presence, "presence");
  const activities = [];
  if (presence.activities !== undefined && presence.activities !== null) {
    if (!Array.isArray(presence.activities)) throw fail("presence.activities must be a list.");
    presence.activities.forEach((entry, i) => {
      const field = `presence.activities[${i}]`;
      // A plain string is a custom status: "- Helping 1,000 servers"
      const item = typeof entry === "string" ? { type: "Custom", name: entry } : section(entry, field);
      const name = text(item.name, `${field}.name`, "").trim();
      if (!name) throw fail(`${field}.name must be set.`);
      const type = choice(item.type, `${field}.type`, ACTIVITY_TYPES, "Custom");
      const streamUrl = url(item.url, `${field}.url`);
      if (streamUrl && type !== "Streaming") throw fail(`${field}.url only works with type Streaming.`);
      activities.push(streamUrl ? { type, name, url: streamUrl } : { type, name });
    });
  }

  // ── commands ──────────────────────────────────────────────────
  const commands = section(raw.commands, "commands");
  let scope = choice(commands.scope, "commands.scope", ["global", "guild"], "global");
  const guildIds = list(commands.guildIds, "commands.guildIds", []);
  const badIds = guildIds.filter((id) => !SNOWFLAKE.test(id));
  if (badIds.length) throw fail(`commands.guildIds must be server IDs (17–20 digits); got ${badIds.join(", ")}.`);
  if (scope === "guild" && guildIds.length === 0 && devMode) {
    // Don't block development over a missing test server: register globally and say how to fix it.
    scope = "global";
    warnings.push("Set DEV_GUILD_ID in .env to register commands in your test server, where changes appear instantly. Using global commands for now.");
  }
  if (scope === "guild" && guildIds.length === 0) {
    throw fail('commands.scope is "guild" but no server IDs are set. Set DEV_GUILD_ID in .env or list them in commands.guildIds.');
  }

  // ── owners ────────────────────────────────────────────────────
  // Entries may hold several comma-separated IDs, so one "${BOT_OWNER_IDS}" can list them all.
  const ownerIds = [...new Set(list(raw.ownerIds, "ownerIds", []).flatMap((entry) => entry.split(/[\s,]+/)).filter(Boolean))];
  const badOwners = ownerIds.filter((id) => !SNOWFLAKE.test(id));
  if (badOwners.length) throw fail(`ownerIds must be user IDs (17–20 digits); got ${badOwners.join(", ")}.`);

  // ── errors ────────────────────────────────────────────────────
  const errors = section(raw.errors, "errors");
  const colorValue = typeof errors.color === "number" ? errors.color : text(errors.color, "errors.color", "Red").trim() || "Red";
  let color;
  try {
    color = resolveColor(/^[0-9a-f]{6}$/i.test(colorValue) ? `#${colorValue}` : colorValue);
  } catch {
    color = NaN;
  }
  if (!Number.isInteger(color)) {
    throw fail(`errors.color must be a hex color like "#ff0000" or a color name (${Object.keys(Colors).join(", ")}); got "${colorValue}".`);
  }

  // ── messages ──────────────────────────────────────────────────
  const messagesRaw = section(raw.messages, "messages");
  const errorTexts = section(messagesRaw.error, "messages.error");
  const unknownMessage = Object.keys(messagesRaw).find((key) => !(key in DEFAULT_MESSAGES));
  if (unknownMessage) throw fail(`messages.${unknownMessage} is not a known message. Known: ${Object.keys(DEFAULT_MESSAGES).join(", ")}.`);
  const unknownErrorText = Object.keys(errorTexts).find((key) => !(key in DEFAULT_MESSAGES.error));
  if (unknownErrorText) throw fail(`messages.error.${unknownErrorText} is not a known message. Known: ${Object.keys(DEFAULT_MESSAGES.error).join(", ")}.`);
  const messages = {
    ...Object.fromEntries(
      Object.entries(DEFAULT_MESSAGES)
        .filter(([key]) => key !== "error")
        .map(([key, fallback]) => [key, text(messagesRaw[key], `messages.${key}`, fallback)])
    ),
    error: Object.fromEntries(
      Object.entries(DEFAULT_MESSAGES.error).map(([key, fallback]) => [key, text(errorTexts[key], `messages.error.${key}`, fallback)])
    ),
  };
  for (const [key, value] of Object.entries({ ...messages, ...messages.error })) {
    if (typeof value === "string" && !value.trim()) throw fail(`messages: "${key}" must not be empty.`);
  }

  // ── logging ───────────────────────────────────────────────────
  const logging = section(raw.logging, "logging");
  const files = section(logging.files, "logging.files");
  const channels = section(logging.channels, "logging.channels");
  const level = choice(logging.level, "logging.level", ["auto", ...LOG_LEVELS], "auto");
  const consoleSetting = logging.console === undefined || logging.console === null || String(logging.console).trim().toLowerCase() === "auto"
    ? !isProduction
    : flag(logging.console, "logging.console", !isProduction);
  const maxSize = text(files.maxSize, "logging.files.maxSize", "20m").trim().toLowerCase();
  if (!/^\d+[kmg]?$/.test(maxSize)) throw fail(`logging.files.maxSize must look like 500k, 20m or 1g (got "${maxSize}").`);

  // ── sharding ──────────────────────────────────────────────────
  const sharding = section(raw.sharding, "sharding");
  const totalShards = String(sharding.totalShards ?? "auto").trim().toLowerCase() === "auto"
    ? "auto"
    : number(sharding.totalShards, "sharding.totalShards", "auto", { min: 1, integer: true });

  // ── paths ─────────────────────────────────────────────────────
  const paths = section(raw.paths, "paths");

  // ── translations ──────────────────────────────────────────────
  const translations = section(raw.translations, "translations");

  // ── tasks ─────────────────────────────────────────────────────
  const tasks = section(raw.tasks, "tasks");
  const timezone = text(tasks.timezone, "tasks.timezone", "").trim();
  if (timezone) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    } catch {
      throw fail(`tasks.timezone must be an IANA time zone like "Europe/Berlin" or "UTC" (got "${timezone}").`);
    }
  }

  // ── health ────────────────────────────────────────────────────
  const health = section(raw.health, "health");
  const healthPath = text(health.path, "health.path", "/health").trim() || "/health";
  if (!/^\/[\w\-./]*$/.test(healthPath)) throw fail(`health.path must start with / (got "${healthPath}").`);
  const healthPort = number(health.port, "health.port", 8080, { min: 1, integer: true });
  if (healthPort > 65535) throw fail(`health.port must be at most 65535 (got ${healthPort}).`);

  return deepFreeze({
    client: {
      intents: names(client.intents, "client.intents", ["Guilds"], INTENT_NAMES, "intent"),
      partials: names(client.partials, "client.partials", [], PARTIAL_NAMES, "partial"),
      allowedMentions: {
        parse: names(mentions.parse, "client.allowedMentions.parse", ["users"], MENTION_TYPES, "mention type"),
        repliedUser: flag(mentions.repliedUser, "client.allowedMentions.repliedUser", true),
      },
      cacheLimits,
    },
    presence: {
      status: choice(presence.status, "presence.status", STATUSES, "online"),
      activities,
      interval: number(presence.interval, "presence.interval", 3600, { min: MIN_PRESENCE_INTERVAL }),
      order: choice(presence.order, "presence.order", ["random", "sequential"], "random"),
    },
    commands: {
      scope,
      guildIds,
      autoDeploy: flag(commands.autoDeploy, "commands.autoDeploy", true),
      defaultCooldown: number(commands.defaultCooldown, "commands.defaultCooldown", 0, { min: 0 }),
    },
    ownerIds,
    errors: {
      supportUrl: url(errors.supportUrl, "errors.supportUrl"),
      ephemeral: flag(errors.ephemeral, "errors.ephemeral", true),
      color,
      codeLength: number(errors.codeLength, "errors.codeLength", 10, { min: 4, integer: true }),
    },
    messages,
    logging: {
      level: level === "auto" ? (isProduction ? "info" : "debug") : level,
      directory: folder(logging.directory, "logging.directory", "logs"),
      console: consoleSetting,
      files: {
        enabled: flag(files.enabled, "logging.files.enabled", true),
        maxSize,
        maxDays: number(files.maxDays, "logging.files.maxDays", 14, { min: 1, integer: true }),
      },
      serviceName: text(logging.serviceName, "logging.serviceName", "").trim() || "echo-bot",
      channels: {
        errors: channelId(channels.errors, "logging.channels.errors"),
        database: channelId(channels.database, "logging.channels.database"),
      },
    },
    sharding: {
      enabled: flag(sharding.enabled, "sharding.enabled", true),
      totalShards,
      respawn: flag(sharding.respawn, "sharding.respawn", true),
      spawnDelay: number(sharding.spawnDelay, "sharding.spawnDelay", 5.5, { min: 0 }),
      spawnTimeout: number(sharding.spawnTimeout, "sharding.spawnTimeout", 30, { min: 1, allow: [-1] }),
    },
    translations: {
      defaultLocale: choice(translations.defaultLocale, "translations.defaultLocale", LOCALES, "en-US"),
      useServerLocale: flag(translations.useServerLocale, "translations.useServerLocale", false),
    },
    tasks: {
      enabled: flag(tasks.enabled, "tasks.enabled", true),
      timezone,
    },
    health: {
      enabled: flag(health.enabled, "health.enabled", true),
      host: text(health.host, "health.host", "127.0.0.1").trim() || "127.0.0.1",
      port: healthPort,
      path: healthPath,
    },
    paths: {
      commands: folder(paths.commands, "paths.commands", "src/commands"),
      events: folder(paths.events, "paths.events", "src/events"),
      components: folder(paths.components, "paths.components", "src/components"),
      handlers: folder(paths.handlers, "paths.handlers", "src/handlers"),
      models: folder(paths.models, "paths.models", "src/database/models"),
      locales: folder(paths.locales, "paths.locales", "src/locales"),
      tasks: folder(paths.tasks, "paths.tasks", "src/tasks"),
    },
    devMode,
    warnings,
    path: configPath,
  });
}

/** The bot settings, loaded once when the bot starts. */
export const botConfig = (() => {
  try {
    return loadBotConfig();
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  }
})();
