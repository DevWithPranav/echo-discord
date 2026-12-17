// Installs the npm driver package(s) for a database, without touching package.json.
// Used by the Dockerfile so the image only contains the driver it needs.
//
// Usage: node src/setup/installDriver.js [driver[,driver...]]
//        (no argument = the driver selected in config/database.yml)
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import YAML from "yaml";
import { DRIVERS, resolveDriverName } from "../database/drivers.js";
import { DEFAULT_CONFIG_PATH, PROJECT_ROOT } from "../database/config.js";

const requested = (process.argv[2] ?? "").trim() || String(YAML.parse(fs.readFileSync(DEFAULT_CONFIG_PATH, "utf8"))?.driver ?? "");
const drivers = requested.split(",").map(resolveDriverName).filter((name) => name !== "none");

const unknown = drivers.filter((name) => !DRIVERS[name]);
if (unknown.length) {
  console.error(`Unknown database driver(s): ${unknown.join(", ")}. Use: ${Object.keys(DRIVERS).join(", ")}, none.`);
  process.exit(1);
}

const packages = [...new Set(drivers.map((name) => DRIVERS[name].package).filter(Boolean))];
if (packages.length === 0) {
  console.log(`No database driver package needed (${drivers.join(", ") || "none"}).`);
  process.exit(0);
}

console.log(`Installing database driver(s): ${packages.join(", ")}`);
const isWindows = process.platform === "win32";
const result = spawnSync(
  isWindows ? "npm.cmd" : "npm",
  ["install", "--no-save", "--omit=dev", "--no-audit", "--no-fund", ...packages],
  { cwd: PROJECT_ROOT, stdio: "inherit", shell: isWindows }
);
process.exit(result.status ?? 1);
