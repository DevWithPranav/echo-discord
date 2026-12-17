// Registers slash commands with Discord.
// - At startup (src/bot.js): first shard only, and only when the commands changed.
// - By hand: npm run commands:deploy [-- --clear-global]  (always registers)
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { REST, Routes } from "discord.js";
import dotenv from "dotenv";
import "colors";
import client from "../../bot/botClientOptions.js";
import { botConfig } from "../../bot/config.js";
import { PROJECT_ROOT } from "../../database/config.js";
import loadCommands from "./loadCommands.js";

dotenv.config({ quiet: true });

/** Remembers what was last registered, so unchanged commands aren't re-sent on every start. */
export const DEFAULT_STATE_FILE = path.join(PROJECT_ROOT, "data", ".commands-state.json");

const log = (message, color = "cyan") => console.log("🧩 System".cyan, ">>".blue, message[color]);

const readState = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

/**
 * Registers the loaded slash commands if they changed since the last registration.
 *
 * @param {object}   [options]
 * @param {boolean}  [options.force]        Register even if nothing changed.
 * @param {boolean}  [options.clearGlobal]  Also remove all global commands (after switching to guild scope).
 * @param {object[]} [options.commands]     Command JSON to register. Default: every loaded command.
 * @param {{ scope: string, guildIds: string[] }} [options.target]  Default: `commands` in config/bot.yml.
 * @param {string}   [options.stateFile]
 * @param {REST}     [options.rest]
 * @returns {Promise<"registered" | "unchanged">}
 */
export async function deployCommands({
  force = false,
  clearGlobal = false,
  commands,
  target = botConfig.commands,
  stateFile = DEFAULT_STATE_FILE,
  rest,
} = {}) {
  const token = process.env.BOT_TOKEN;
  const applicationId = process.env.DISCORD_ID;
  if (!token || !applicationId) throw new Error("BOT_TOKEN and DISCORD_ID must be set in .env to register slash commands.");

  if (!commands) {
    if (!client.commands?.size) await loadCommands();
    commands = [...client.commands.values()].map((command) => command.data.toJSON());
  }

  const routes =
    target.scope === "guild"
      ? target.guildIds.map((id) => ({ where: `server ${id}`, route: Routes.applicationGuildCommands(applicationId, id) }))
      : [{ where: "all servers (global)", route: Routes.applicationCommands(applicationId) }];

  const hash = createHash("sha256")
    .update(JSON.stringify({ applicationId, scope: target.scope, guildIds: target.scope === "guild" ? target.guildIds : [], commands }))
    .digest("hex");

  if (!force && !clearGlobal && readState(stateFile)?.hash === hash) {
    log(`Slash commands unchanged (${commands.length}), skipping registration.`, "grey");
    return "unchanged";
  }

  rest ??= new REST({ version: "10" }).setToken(token);
  if (clearGlobal && target.scope === "guild") {
    await rest.put(Routes.applicationCommands(applicationId), { body: [] });
    log("Removed all global slash commands.", "yellow");
  }
  for (const { route } of routes) await rest.put(route, { body: commands });

  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(
    stateFile,
    JSON.stringify({ hash, scope: target.scope, count: commands.length, registeredAt: new Date().toISOString() }, null, 2)
  );
  log(`✅ Registered ${commands.length} slash command(s) in ${routes.map((r) => r.where).join(", ")}.`, "green");
  return "registered";
}

export default deployCommands;

// ── CLI: npm run commands:deploy [-- --clear-global] ──
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    await deployCommands({ force: true, clearGlobal: process.argv.includes("--clear-global") });
    process.exit(0);
  } catch (err) {
    console.error("❌ System".cyan, ">>".blue, `Could not register slash commands: ${err.message}`.red);
    process.exit(1);
  }
}
