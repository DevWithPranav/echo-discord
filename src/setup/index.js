// Interactive setup: bot credentials + database choice.
// Usage: npm run setup
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import dotenv from "dotenv";
import YAML from "yaml";
import "colors";
import { select, input, password, confirm } from "@inquirer/prompts";
import { DRIVERS, isPackageInstalled, isPackageDeclared } from "../database/drivers.js";
import { PROJECT_ROOT, DEFAULT_CONFIG_PATH } from "../database/config.js";
import { setEnvValues } from "./envFile.js";

const ENV_PATH = path.join(PROJECT_ROOT, ".env");
const ENV_EXAMPLE_PATH = path.join(PROJECT_ROOT, ".env.example");

const say = (message) => console.log("Setup".cyan, ">>".blue, message);
const tip = (message) => console.log("  " + message.grey);
const required = (label) => (value) => (value.trim() ? true : `${label} is required`);

function runNpm(args) {
  const isWindows = process.platform === "win32";
  say(`Running: npm ${args.join(" ")}`.yellow);
  const result = spawnSync(isWindows ? "npm.cmd" : "npm", args, { cwd: PROJECT_ROOT, stdio: "inherit", shell: isWindows });
  return result.status === 0;
}

/** Asks for a value, offering the current one as the default. Secrets can be kept by pressing Enter. */
async function ask(env, key, { message, secret = false, fallback, validate } = {}) {
  const current = env[key];
  if (secret) {
    const value = await password({
      message: current ? `${message} (Enter to keep the current one)` : message,
      mask: "*",
      validate: (v) => (current && v === "" ? true : validate ? validate(v) : true),
    });
    return value === "" ? current : value.trim();
  }
  return (await input({ message, default: current || fallback, validate })).trim();
}

async function askDatabase(driver, env, configDoc) {
  switch (driver) {
    case "d1":
      tip("Find these in the Cloudflare dashboard:");
      tip("• Account ID: Workers & Pages → Overview (right sidebar)");
      tip("• Database ID: Storage & Databases → D1 → your database");
      tip("• API token: My Profile → API Tokens → Create Token → Custom, permission Account › D1 › Edit");
      return {
        CLOUDFLARE_ACCOUNT_ID: await ask(env, "CLOUDFLARE_ACCOUNT_ID", {
          message: "Cloudflare account ID:",
          validate: (v) => /^[0-9a-f]{32}$/i.test(v.trim()) || "Should be 32 hex characters",
        }),
        CLOUDFLARE_D1_DATABASE_ID: await ask(env, "CLOUDFLARE_D1_DATABASE_ID", {
          message: "D1 database ID:",
          validate: (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim()) || "Should be a UUID",
        }),
        CLOUDFLARE_API_TOKEN: await ask(env, "CLOUDFLARE_API_TOKEN", {
          message: "Cloudflare API token:",
          secret: true,
          validate: required("API token"),
        }),
      };

    case "sqlite": {
      const current = configDoc.getIn(["connections", "sqlite", "file"]) ?? "./data/bot.sqlite";
      const file = (await input({ message: "Database file:", default: String(current) })).trim();
      configDoc.setIn(["connections", "sqlite", "file"], file);
      return {};
    }

    case "mongodb":
      return {
        MONGO_URI: await ask(env, "MONGO_URI", {
          message: "MongoDB connection URI:",
          fallback: "mongodb://localhost:27017",
          validate: (v) => /^mongodb(\+srv)?:\/\//.test(v.trim()) || "Should start with mongodb:// or mongodb+srv://",
        }),
        MONGO_DB_NAME: await ask(env, "MONGO_DB_NAME", { message: "Database name:", fallback: "echo-bot" }),
      };

    case "mysql":
      tip("Format: mysql://user:password@host:3306/database  (URL-encode special characters in the password)");
      return {
        MYSQL_URL: await ask(env, "MYSQL_URL", {
          message: "MySQL / MariaDB connection URL:",
          secret: true,
          validate: (v) => /^(mysql|mariadb):\/\/.+/.test(v.trim()) || "Should start with mysql://",
        }),
      };

    case "postgres":
      tip("Format: postgres://user:password@host:5432/database  (cloud hosts show this as the connection string)");
      return {
        POSTGRES_URL: await ask(env, "POSTGRES_URL", {
          message: "PostgreSQL connection URL:",
          secret: true,
          validate: (v) => /^postgres(ql)?:\/\/.+/.test(v.trim()) || "Should start with postgres://",
        }),
      };

    default:
      return {};
  }
}

async function main() {
  console.log("\n" + "  Echo Discord — setup  ".bgCyan.black + "\n");

  if (!fs.existsSync(ENV_PATH)) {
    fs.copyFileSync(ENV_EXAMPLE_PATH, ENV_PATH);
    say("Created .env from .env.example");
  }
  const env = dotenv.parse(fs.readFileSync(ENV_PATH));
  const updates = {};

  // ── Bot credentials (only asked when missing) ──
  if (!env.BOT_TOKEN || env.BOT_TOKEN === "your-token-here") {
    tip("Discord Developer Portal → your app → Bot → Reset Token");
    updates.BOT_TOKEN = await ask(env, "BOT_TOKEN", { message: "Discord bot token:", secret: true, validate: required("Bot token") });
  }
  if (!env.DISCORD_ID) {
    tip("Discord Developer Portal → your app → General Information → Application ID");
    updates.DISCORD_ID = await ask(env, "DISCORD_ID", {
      message: "Discord application ID:",
      validate: (v) => /^\d{17,20}$/.test(v.trim()) || "Should be a 17–20 digit number",
    });
  }

  // ── Database ──
  const configDoc = YAML.parseDocument(fs.readFileSync(DEFAULT_CONFIG_PATH, "utf8"));
  const currentDriver = String(configDoc.get("driver") ?? "");
  const driver = await select({
    message: "Which database should the bot use?",
    default: DRIVERS[currentDriver] ? currentDriver : "sqlite",
    choices: [
      ...Object.entries(DRIVERS).map(([value, info]) => ({ name: info.label, value, description: info.hint })),
      { name: "None", value: "none", description: "Run the bot without a database" },
    ],
  });
  Object.assign(updates, await askDatabase(driver, env, configDoc));

  configDoc.set("driver", driver);
  fs.writeFileSync(DEFAULT_CONFIG_PATH, configDoc.toString());
  setEnvValues(ENV_PATH, updates);
  say(`Saved: config/database.yml (driver: ${driver})${Object.keys(updates).length ? " and .env" : ""}`.green);

  // ── Driver packages: install the chosen one, offer to remove the others ──
  const pkg = DRIVERS[driver]?.package;
  let driverReady = !pkg || isPackageInstalled(pkg);
  if (!driverReady) {
    const install = await confirm({ message: `${DRIVERS[driver].label} needs the "${pkg}" package. Install it now?`, default: true });
    driverReady = install && runNpm(["install", pkg]);
    if (!driverReady) tip(`Install it later with: npm install ${pkg}`);
  }

  const unused = Object.entries(DRIVERS)
    .filter(([key, info]) => key !== driver && info.package && isPackageDeclared(info.package))
    .map(([, info]) => info.package);
  if (unused.length && (await confirm({ message: `Remove drivers you're not using (${unused.join(", ")})?`, default: true }))) {
    runNpm(["uninstall", ...unused]);
  }

  // ── Connection test (separate process so a freshly installed driver is picked up) ──
  if (driver !== "none" && driverReady && (await confirm({ message: "Test the database connection now?", default: true }))) {
    const check = spawnSync(process.execPath, [path.join(PROJECT_ROOT, "src", "database", "check.js")], {
      cwd: PROJECT_ROOT,
      stdio: "inherit",
    });
    if (check.status !== 0) tip("Fix the setting above, then run: npm run db:check");
  }

  console.log();
  say("Done! Start the bot with: npm start".green);
}

main().catch((err) => {
  if (err?.name === "ExitPromptError") {
    console.log("\nSetup cancelled — nothing else was changed.");
    process.exit(130);
  }
  console.error("Setup".cyan, ">>".blue, `❌ ${err.message}`.red);
  process.exit(1);
});
