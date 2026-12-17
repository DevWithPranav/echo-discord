import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import "colors";
import { loadDatabaseConfig } from "./config.js";
import { DRIVERS, assertDriverInstalled } from "./drivers.js";
import { Model } from "./model.js";
import { DatabaseError, ValidationError } from "./errors.js";

const DEFAULT_MODELS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "models");

const models = new Map();
let adapter = null;
let activeConfig = null;
let connecting = null;

function getAdapter() {
  if (adapter) return adapter;
  if (activeConfig?.driver === "none") {
    throw new DatabaseError('The database is disabled ("driver: none" in config/database.yml).');
  }
  throw new DatabaseError("The database isn't connected yet. It connects when the bot starts — don't run queries at import time.");
}

/**
 * Defines a model that works on every supported database.
 *
 * @example
 * export default defineModel("User", {
 *   userId:   { type: "string", required: true, unique: true },
 *   xp:       { type: "integer", default: 0 },
 *   settings: { type: "json", default: () => ({}) },
 * });
 *
 * @param {string} name   Model name, e.g. "GuildSetting" (table: guild_settings).
 * @param {Record<string, string | { type: string, required?: boolean, unique?: boolean, index?: boolean, default?: any, length?: number }>} fields
 * @param {{ table?: string, timestamps?: boolean }} [options]
 */
export function defineModel(name, fields, options = {}) {
  if (models.has(name)) throw new DatabaseError(`Model "${name}" is defined more than once.`);
  const model = new Model(name, fields, options, getAdapter);
  models.set(name, model);
  return model;
}

async function importModels(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await importModels(full);
    else if (entry.name.endsWith(".js")) await import(pathToFileURL(full).href);
  }
}

async function createAdapter(config) {
  assertDriverInstalled(config.driver);
  if (config.driver === "mongodb") {
    const { createMongoAdapter } = await import("./adapters/mongo.js");
    return createMongoAdapter(config);
  }
  const { createSqlAdapter } = await import("./adapters/sql.js");
  return createSqlAdapter(config);
}

/**
 * Reads config/database.yml, connects, loads every model in src/database/models and
 * (when `sync: true`) creates missing tables/columns. Safe to call more than once.
 *
 * @param {{ sync?: boolean, modelsDir?: string, configPath?: string }} [options]
 */
export async function connectDatabase({ sync, modelsDir = DEFAULT_MODELS_DIR, configPath } = {}) {
  if (adapter) return db;
  if (connecting) return connecting;

  connecting = (async () => {
    const config = loadDatabaseConfig(configPath);
    if (sync !== undefined) config.sync = sync;
    activeConfig = config;

    if (config.driver === "none") {
      console.log("Database".cyan, ">>".blue, "Disabled (driver: none)".yellow);
      return db;
    }

    await importModels(modelsDir);
    const created = await createAdapter(config);
    adapter = created;

    try {
      if (config.sync) for (const model of models.values()) await model.sync();
    } catch (err) {
      adapter = null;
      await created.close().catch(() => {});
      throw err;
    }

    const count = models.size;
    console.log(
      "Database".cyan,
      ">>".blue,
      `✅ Connected to ${DRIVERS[config.driver].label} (${count} model${count === 1 ? "" : "s"})`.green
    );
    return db;
  })();

  try {
    return await connecting;
  } finally {
    connecting = null;
  }
}

/** The active database. Also available as `client.db` inside commands and events. */
export const db = {
  /** Driver key from config: "d1", "sqlite", "mongodb", "mysql", "postgres" or "none". */
  get driver() {
    return activeConfig?.driver ?? null;
  },
  /** Human-readable database name, e.g. "Cloudflare D1". */
  get label() {
    return DRIVERS[activeConfig?.driver]?.label ?? "None";
  },
  get connected() {
    return adapter !== null;
  },
  /**
   * The underlying client for anything the model API doesn't cover:
   * a knex instance (SQLite/MySQL/PostgreSQL), a mongoose Connection (MongoDB),
   * or `{ query(sql, params) }` (Cloudflare D1).
   */
  get raw() {
    return getAdapter().raw;
  },
  /** Looks up a model by name: `db.model("User")`. */
  model(name) {
    const model = models.get(name);
    if (!model) {
      throw new DatabaseError(`No model named "${name}". Known models: ${[...models.keys()].join(", ") || "none"}.`);
    }
    return model;
  },
  /** Names of all defined models. */
  get models() {
    return [...models.keys()];
  },
  /** Closes the connection (called on shutdown). */
  async close() {
    if (!adapter) return;
    const current = adapter;
    adapter = null;
    await current.close();
  },
};

export { DatabaseError, ValidationError };
