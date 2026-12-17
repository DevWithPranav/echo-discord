import { ApplicationCommandType, Collection } from "discord.js";
import client from "../../bot/botClientOptions.js";
import logger from "../../logger.js";
import colors from "colors";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { botConfig } from "../../bot/config.js";
import { validateGuards } from "../../bot/guards.js";
import { commandKey } from "../../bot/registry.js";

// Slash commands under their name, context menus under "user:<name>" / "message:<name>".
client.commands = new Collection();

const emoji = {
  folder: "📁",
  success: "✅",
  warn: "⚠️",
  error: "❌",
  load: "📦",
};

const TYPE_LABELS = {
  [ApplicationCommandType.ChatInput]: "command",
  [ApplicationCommandType.User]: "user context menu",
  [ApplicationCommandType.Message]: "message context menu",
};

/** Checks a command file; returns the problems found (empty when it can be loaded). */
export function validateCommand(command) {
  if (!command?.data || typeof command.execute !== "function") return ['missing "data" or "execute"'];
  if (typeof command.data.toJSON !== "function") return ['"data" must be a SlashCommandBuilder or ContextMenuCommandBuilder'];

  const problems = validateGuards(command);
  const type = command.data.toJSON().type ?? ApplicationCommandType.ChatInput;
  if (!TYPE_LABELS[type]) problems.push(`unsupported command type ${type}`);
  if (command.autocomplete !== undefined && typeof command.autocomplete !== "function") problems.push('"autocomplete" must be a function');
  if (command.autocomplete && type !== ApplicationCommandType.ChatInput) problems.push("only slash commands support autocomplete");
  return problems;
}

const loadCommands = async () => {
  const foldersPath = botConfig.paths.commands; // `paths.commands` in config/bot.yml
  try {
    if (!fs.existsSync(foldersPath)) {
      throw new Error(`Commands folder not found at: ${foldersPath}`);
    }

    client.commands.clear();
    const commandFolders = fs.readdirSync(foldersPath);

    for (const folder of commandFolders) {
      const commandsPath = path.join(foldersPath, folder);

      if (!fs.lstatSync(commandsPath).isDirectory()) {
        logger.warn(`${emoji.warn} Skipping non-directory: ${commandsPath}`);
        continue;
      }

      const commandFiles = fs
        .readdirSync(commandsPath)
        .filter((file) => file.endsWith(".js"));

      for (const file of commandFiles) {
        const filePath = path.join(commandsPath, file);

        try {
          const commandModule = await import(pathToFileURL(filePath).href);
          const command = commandModule.default;

          const problems = validateCommand(command);
          if (problems.length) {
            logger.warn(`${emoji.warn} Skipped command at ${filePath}: ${problems.join("; ")}`);
            continue;
          }

          const { name, type = ApplicationCommandType.ChatInput } = command.data.toJSON();
          const key = commandKey(type, name);
          if (client.commands.has(key)) {
            logger.warn(`${emoji.warn} Two ${TYPE_LABELS[type]}s are named "${name}"; ${filePath} replaces the first one.`);
          }

          client.commands.set(key, command);
          console.log(`${emoji.success} Loaded ${TYPE_LABELS[type]}: ${name}`.green);
        } catch (err) {
          logger.error(
            `${emoji.error} Failed to load command at ${filePath}: ${err.message}`
          );
        }
      }
    }

    const count = client.commands.size;
    console.log(`${emoji.load} Total commands loaded: ${count} ${count === 0 ? "(⚠️ None loaded!)" : ""}`)
  } catch (err) {
    logger.error(`${emoji.error} Critical error loading commands: ${err.message}`);
    process.exit(1);
  }
};

export default loadCommands;
