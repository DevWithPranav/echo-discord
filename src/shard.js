import { ShardingManager } from "discord.js";
import { fileURLToPath } from "url";
import path from "path";
import colors from "colors";
import dotenv from "dotenv";
import { botConfig } from "./bot/config.js";
import { managerHealth, startHealthServer } from "./bot/health.js";
dotenv.config({ quiet: true });

// === Constants & Setup ===
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
if (process.stdout.isTTY) console.clear();

// === Logging Helpers ===
const emoji = {
  startup: "🚀",
  ready: "✅",
  error: "❌",
  warning: "⚠️",
  reconnect: "🔄",
  shard: "🧩",
};

const logSystem = (message, color = "cyan") =>
  console.log(`${emoji.shard} System`.cyan, ">>".blue, message[color]);

const logError = (message) =>
  console.error(`${emoji.error} System`.cyan, ">>".blue, message.red);

// === Env Validation ===
if (!process.env.BOT_TOKEN) {
  logError("BOT_TOKEN is not defined in the .env file.");
  process.exit(1);
}

// `sharding` in config/bot.yml
const { enabled, totalShards, respawn, spawnDelay, spawnTimeout } = botConfig.sharding;

if (!enabled) {
  // Single process: run the bot right here (it sets up its own error handling).
  logSystem(`${emoji.startup} Sharding is off: starting the bot in one process...`, "green");
  await import("./bot.js");
} else {
  startShards();
}

function startShards() {
  // === Initialize Sharding Manager ===
  const manager = new ShardingManager(path.join(__dirname, "bot.js"), {
    totalShards,
    token: process.env.BOT_TOKEN,
    respawn,
    silent: false,
  });

  logSystem(`${emoji.startup} Launching Shards...`, "green");

  // 🩺 Health endpoint for all shards (`health` in config/bot.yml)
  startHealthServer(botConfig.health, managerHealth(manager, Date.now()), {
    info: (message) => logSystem(`🩺 ${message}`, "grey"),
    warn: (message) => logSystem(`${emoji.warning} ${message}`, "yellow"),
  });

  // === Shard Lifecycle Events ===
  manager.on("shardCreate", (shard) => {
    logSystem(`🆕 Starting Shard #${shard.id}`, "yellow");

    shard.on("death", (process) => {
      logError(`💀 Shard #${shard.id} died (code ${process.exitCode}).${respawn ? " Restarting..." : ""}`);
    });

    shard.on("disconnect", (event) => {
      logError(`🔌 Shard #${shard.id} disconnected. Close event:`);
      console.error(event);
    });

    shard.on("reconnecting", () => {
      logSystem(`🔁 Shard #${shard.id} reconnecting...`, "cyan");
    });

    shard.on("ready", () => {
      logSystem(`✅ Shard #${shard.id} is ready!`, "green");
    });

    shard.on("resume", () => {
      logSystem(`🔄 Shard #${shard.id} resumed successfully.`, "green");
    });

    shard.on("message", (msg) => {
      logSystem(`📩 Shard #${shard.id} message: ${msg}`, "grey");
    });
  });

  // === Spawn the Shards ===
  manager
    .spawn({
      delay: Math.round(spawnDelay * 1000),
      timeout: spawnTimeout === -1 ? -1 : Math.round(spawnTimeout * 1000),
    })
    .then(() => logSystem("🎉 All shards spawned successfully!", "green"))
    .catch((err) => {
      logError("Failed to spawn shards:");
      console.error(err);
      process.exit(1);
    });

  // === Global Error Handling ===
  process.on("unhandledRejection", (reason) => {
    logError("UNHANDLED REJECTION:");
    console.error(reason);
  });

  process.on("uncaughtException", (error) => {
    logError("UNCAUGHT EXCEPTION:");
    console.error(error);
    process.exit(1);
  });

  process.on("warning", (warn) => {
    logSystem(`${emoji.warning} Node Warning: ${warn.message}`, "yellow");
  });
}
