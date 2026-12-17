import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { DRIVERS, resolveDriverName } from "./drivers.js";
import { DatabaseError } from "./errors.js";

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DEFAULT_CONFIG_PATH = path.join(PROJECT_ROOT, "config", "database.yml");

const PLACEHOLDER = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;
const WHOLE_PLACEHOLDER = /^\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}$/;

const envValue = (name) => {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
};

/**
 * Replaces ${NAME} / ${NAME:-fallback} with values from process.env, recursively.
 * A value that is only a placeholder becomes `undefined` when the variable is unset
 * (so missing settings are detected), otherwise unset variables become "".
 */
export function interpolateEnv(value) {
  if (typeof value === "string") {
    const whole = value.match(WHOLE_PLACEHOLDER);
    if (whole) return envValue(whole[1]) ?? whole[2];
    return value.replace(PLACEHOLDER, (_, name, fallback) => envValue(name) ?? fallback ?? "");
  }
  if (Array.isArray(value)) return value.map(interpolateEnv);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, interpolateEnv(v)]));
  }
  return value;
}

/** Each driver needs one of these groups of settings to be filled in. */
const REQUIRED_SETTINGS = {
  d1: [["accountId", "databaseId", "apiToken"]],
  sqlite: [["file"]],
  mongodb: [["uri"]],
  mysql: [["url"], ["host", "database"]],
  postgres: [["url"], ["host", "database"]],
};

/**
 * Reads config/database.yml (or $DATABASE_CONFIG), fills in .env values and validates it.
 * @returns {{ driver: string, sync: boolean, logging: boolean, path: string, connection: object|null }}
 */
export function loadDatabaseConfig(configPath = process.env.DATABASE_CONFIG || DEFAULT_CONFIG_PATH) {
  const shownPath = path.relative(PROJECT_ROOT, configPath) || configPath;

  if (!fs.existsSync(configPath)) {
    throw new DatabaseError(`Database config not found at ${shownPath}. Run "npm run setup" to create it.`);
  }

  let raw;
  try {
    raw = YAML.parse(fs.readFileSync(configPath, "utf8")) ?? {};
  } catch (err) {
    throw new DatabaseError(`Could not read ${shownPath}: ${err.message}`, { cause: err });
  }

  const driver = resolveDriverName(raw.driver);
  const base = { driver, sync: raw.sync !== false, logging: raw.logging === true, path: configPath };

  if (driver === "none") return { ...base, connection: null };

  if (!DRIVERS[driver]) {
    throw new DatabaseError(
      `Unknown database driver "${raw.driver}" in ${shownPath}. ` +
        `Use one of: ${[...Object.keys(DRIVERS), "none"].join(", ")}.`
    );
  }

  const rawConnection = raw.connections?.[driver] ?? {};
  const connection = interpolateEnv(rawConnection);
  const isSet = (key) => connection[key] !== undefined && connection[key] !== null && String(connection[key]).trim() !== "";

  const groups = REQUIRED_SETTINGS[driver];
  if (!groups.some((keys) => keys.every(isSet))) {
    // Report against the group the user seems to be using (or the first one).
    const keys = groups.find((group) => group.some(isSet)) ?? groups[0];
    const missing = keys
      .filter((key) => !isSet(key))
      .map((key) => {
        const source = rawConnection[key];
        const envHint = typeof source === "string" && source.includes("${") ? ` (from ${source})` : "";
        return `connections.${driver}.${key}${envHint}`;
      });
    throw new DatabaseError(
      `${DRIVERS[driver].label} is selected in ${shownPath}, but these settings are empty: ${missing.join(", ")}. ` +
        `Fill them in .env or run "npm run setup".`
    );
  }

  return { ...base, connection };
}
