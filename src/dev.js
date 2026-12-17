// Development mode: npm run start:dev
// Runs the bot in one process (no sharding) with the `development` settings from
// config/bot.yml, and restarts it when code, config or .env change.
// Type "rs" + Enter to restart by hand. Production (npm start) is not affected.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import "colors";
import { PROJECT_ROOT } from "./database/config.js";
import { DEV_MODE_ENV, loadBotConfig } from "./bot/config.js";

const BOT_ENTRY = path.join(PROJECT_ROOT, "src", "bot.js");
const WATCHED_FILE = /\.(c|m)?js$|\.ya?ml$|\.json$|(^|[\\/])\.env$/;
const RESTART_DELAY = 300; // ms: editors often write a file in several steps

const say = (message, color = "cyan") => console.log("🛠️  Dev".magenta, ">>".blue, message[color]);

/** Folders to watch: src/, config/ and any configured paths outside src/. */
function watchTargets() {
  let paths = {};
  try {
    paths = loadBotConfig(undefined, { devMode: true }).paths;
  } catch {
    // An invalid config is reported by the bot itself; watch the defaults until it's fixed.
  }
  const folders = [path.join(PROJECT_ROOT, "src"), path.join(PROJECT_ROOT, "config"), ...Object.values(paths)];
  const unique = [...new Set(folders.map((folder) => path.resolve(folder)))];
  // Drop folders inside another watched folder.
  return unique.filter((folder) => fs.existsSync(folder) && !unique.some((other) => other !== folder && folder.startsWith(other + path.sep)));
}

let bot = null;
let restarting = false;
let timer = null;

function start() {
  say("Starting the bot...", "green");
  bot = spawn(process.execPath, [BOT_ENTRY], {
    cwd: PROJECT_ROOT,
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, [DEV_MODE_ENV]: "1" },
  });
  bot.on("exit", (code, signal) => {
    bot = null;
    if (restarting) {
      restarting = false;
      start();
    } else {
      say(`Bot stopped (${signal ?? `exit code ${code}`}). Waiting for a file change to restart...`, code ? "red" : "yellow");
    }
  });
}

function restart(reason) {
  say(`${reason} → restarting`, "yellow");
  if (!bot) return start();
  restarting = true;
  bot.kill();
}

function scheduleRestart(reason) {
  clearTimeout(timer);
  timer = setTimeout(() => restart(reason), RESTART_DELAY);
}

for (const folder of watchTargets()) {
  fs.watch(folder, { recursive: true }, (_event, filename) => {
    if (filename && WATCHED_FILE.test(filename)) {
      scheduleRestart(`${path.relative(PROJECT_ROOT, path.join(folder, filename))} changed`);
    }
  });
}

const envFile = path.join(PROJECT_ROOT, ".env");
if (fs.existsSync(envFile)) fs.watchFile(envFile, { interval: 1000 }, () => scheduleRestart(".env changed"));

if (process.stdin.isTTY) {
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (line) => {
    if (line.trim() === "rs") restart("Manual restart");
  });
}

const stop = () => {
  if (bot) bot.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

say(`Watching ${watchTargets().map((folder) => path.relative(PROJECT_ROOT, folder) || ".").join(", ")} and .env. Type "rs" to restart.`, "grey");
start();
