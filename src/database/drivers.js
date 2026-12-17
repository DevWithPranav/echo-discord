import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { DatabaseError } from "./errors.js";

const require = createRequire(import.meta.url);
const PACKAGE_JSON = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "package.json");

/**
 * Supported databases. `package` is the npm driver that must be installed to use it
 * (installed on demand by `npm run setup`); D1 talks HTTP and needs no driver.
 */
export const DRIVERS = Object.freeze({
  d1: { label: "Cloudflare D1", package: null, hint: "Serverless SQLite on Cloudflare (HTTP API)" },
  sqlite: { label: "SQLite", package: "better-sqlite3", hint: "A local file, zero setup — great for development" },
  mongodb: { label: "MongoDB", package: "mongoose", hint: "Document database (local or MongoDB Atlas)" },
  mysql: { label: "MySQL / MariaDB", package: "mysql2", hint: "Popular SQL database, common on shared hosting" },
  postgres: { label: "PostgreSQL", package: "pg", hint: "SQL database (local, Neon, Supabase, Railway…)" },
});

const ALIASES = {
  mongo: "mongodb",
  mariadb: "mysql",
  postgresql: "postgres",
  pg: "postgres",
  sqlite3: "sqlite",
  cloudflare: "d1",
};

/** Normalises a driver name from config ("MariaDB" → "mysql"). Returns "none" for none/off/false. */
export function resolveDriverName(name) {
  const key = String(name ?? "").trim().toLowerCase();
  if (["none", "off", "false", "disabled"].includes(key)) return "none";
  return ALIASES[key] ?? key;
}

/** True when an npm package can be resolved from this project. */
export function isPackageInstalled(pkg) {
  try {
    require.resolve(pkg);
    return true;
  } catch {
    return false;
  }
}

/** True when package.json lists the package as a dependency. */
export function isPackageDeclared(pkg) {
  try {
    const json = JSON.parse(fs.readFileSync(PACKAGE_JSON, "utf8"));
    return Boolean(json.dependencies?.[pkg] || json.devDependencies?.[pkg] || json.optionalDependencies?.[pkg]);
  } catch {
    return false;
  }
}

/** Throws a clear "install X" error when the selected database's driver package is missing. */
export function assertDriverInstalled(driver) {
  const info = DRIVERS[driver];
  if (!info?.package || isPackageInstalled(info.package)) return;
  throw new DatabaseError(
    `${info.label} needs the "${info.package}" package, which isn't installed. ` +
      `Run "npm install ${info.package}" (or "npm run setup").`
  );
}
