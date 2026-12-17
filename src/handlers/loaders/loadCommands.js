import {
  ApplicationCommandType,
  Collection,
  SlashCommandBuilder,
  SlashCommandSubcommandBuilder,
  SlashCommandSubcommandGroupBuilder,
} from "discord.js";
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

/** In a command folder: the file that defines the command itself, and the one that defines a group. */
export const COMMAND_FILE = "_command.js";
export const GROUP_FILE = "_group.js";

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

const importDefault = async (file) => (await import(pathToFileURL(file).href)).default;
const jsFiles = (dir) => fs.readdirSync(dir).filter((file) => file.endsWith(".js") && !file.startsWith("_")).sort();
const subfolders = (dir) => fs.readdirSync(dir).filter((entry) => fs.statSync(path.join(dir, entry)).isDirectory()).sort();

/** Checks a subcommand file: data is a SlashCommandSubcommandBuilder, plus execute and optional rules. */
function validateSubcommand(sub) {
  if (!sub?.data || typeof sub.execute !== "function") return ['missing "data" or "execute"'];
  // Builder classes, not JSON types: a subcommand and a slash command both have type 1.
  if (!(sub.data instanceof SlashCommandSubcommandBuilder)) return ['"data" must be a SlashCommandSubcommandBuilder'];
  const problems = validateGuards(sub);
  if (sub.autocomplete !== undefined && typeof sub.autocomplete !== "function") problems.push('"autocomplete" must be a function');
  return problems;
}

/** Checks a _command.js or _group.js file: data of the right builder, no options of its own, optional rules. */
function validateParent(parent, kind) {
  const isGroup = kind === "group";
  const builder = isGroup ? "SlashCommandSubcommandGroupBuilder" : "SlashCommandBuilder";
  if (!parent?.data) return [`missing "data" (a ${builder})`];
  if (!(parent.data instanceof (isGroup ? SlashCommandSubcommandGroupBuilder : SlashCommandBuilder))) return [`"data" must be a ${builder}`];
  const json = parent.data.toJSON();
  const problems = validateGuards(parent);
  if (json.options?.length) problems.push("options go in the subcommand files, not here");
  if (parent.execute !== undefined) problems.push("execute() goes in the subcommand files, not here");
  return problems;
}

/**
 * Builds one slash command from a folder:
 *   ticket/_command.js        the command: SlashCommandBuilder with name and description, optional rules
 *   ticket/open.js            /ticket open: SlashCommandSubcommandBuilder + execute (+ autocomplete, rules)
 *   ticket/admin/_group.js    the group: SlashCommandSubcommandGroupBuilder, optional rules
 *   ticket/admin/reset.js     /ticket admin reset
 * @returns {{ command: object|null, problems: string[] }} problems are per file; a broken subcommand is left out.
 */
export async function buildCommandFromFolder(dir) {
  const problems = [];
  const where = (file) => path.relative(botConfig.paths.commands, file) || file;
  const commandFile = path.join(dir, COMMAND_FILE);
  if (!fs.existsSync(commandFile)) return { command: null, problems: [`${where(dir)}: missing ${COMMAND_FILE}`] };

  const parent = await importDefault(commandFile);
  const parentProblems = validateParent(parent, "command");
  if (parentProblems.length) return { command: null, problems: [`${where(commandFile)}: ${parentProblems.join("; ")}`] };

  const subcommands = new Map(); // "open" or "admin reset" → { module, group }
  const options = [];

  const addSubcommands = async (folder, group) => {
    const json = [];
    for (const file of jsFiles(folder)) {
      const filePath = path.join(folder, file);
      try {
        const sub = await importDefault(filePath);
        const subProblems = validateSubcommand(sub);
        if (subProblems.length) {
          problems.push(`${where(filePath)}: ${subProblems.join("; ")}`);
          continue;
        }
        const subJson = sub.data.toJSON();
        const route = group ? `${group.json.name} ${subJson.name}` : subJson.name;
        if (subcommands.has(route)) {
          problems.push(`${where(filePath)}: another file already defines "${route}"`);
          continue;
        }
        subcommands.set(route, { module: sub, group: group?.module });
        json.push(subJson);
      } catch (err) {
        problems.push(`${where(filePath)}: ${err.message}`);
      }
    }
    return json;
  };

  options.push(...(await addSubcommands(dir, null)));

  for (const folder of subfolders(dir)) {
    const groupDir = path.join(dir, folder);
    const groupFile = path.join(groupDir, GROUP_FILE);
    if (!fs.existsSync(groupFile)) {
      problems.push(`${where(groupDir)}: missing ${GROUP_FILE}`);
      continue;
    }
    try {
      const groupModule = await importDefault(groupFile);
      const groupProblems = validateParent(groupModule, "group");
      if (groupProblems.length) {
        problems.push(`${where(groupFile)}: ${groupProblems.join("; ")}`);
        continue;
      }
      const group = { module: groupModule, json: groupModule.data.toJSON() };
      const groupOptions = await addSubcommands(groupDir, group);
      if (groupOptions.length) options.push({ ...group.json, options: groupOptions });
      else problems.push(`${where(groupDir)}: the group has no subcommands`);
    } catch (err) {
      problems.push(`${where(groupFile)}: ${err.message}`);
    }
  }

  if (subcommands.size === 0) return { command: null, problems: [...problems, `${where(dir)}: no subcommands`] };

  const parentJson = parent.data.toJSON();
  // A fresh object, so loading twice never adds the subcommands to the builder twice.
  const command = {
    ...parent,
    data: { name: parentJson.name, toJSON: () => ({ ...parentJson, options }) },
    subcommands,
  };
  return { command, problems };
}

const loadCommands = async () => {
  const foldersPath = botConfig.paths.commands; // `paths.commands` in config/bot.yml
  try {
    if (!fs.existsSync(foldersPath)) {
      throw new Error(`Commands folder not found at: ${foldersPath}`);
    }

    client.commands.clear();

    const register = (command, source) => {
      const { name, type = ApplicationCommandType.ChatInput } = command.data.toJSON();
      const key = commandKey(type, name);
      if (client.commands.has(key)) {
        logger.warn(`${emoji.warn} Two ${TYPE_LABELS[type]}s are named "${name}"; ${source} replaces the first one.`);
      }
      client.commands.set(key, command);
      const subs = command.subcommands ? ` (${[...command.subcommands.keys()].join(", ")})` : "";
      console.log(`${emoji.success} Loaded ${TYPE_LABELS[type]}: ${name}${subs}`.green);
    };

    for (const folder of fs.readdirSync(foldersPath)) {
      const commandsPath = path.join(foldersPath, folder);

      if (!fs.lstatSync(commandsPath).isDirectory()) {
        logger.warn(`${emoji.warn} Skipping non-directory: ${commandsPath}`);
        continue;
      }

      // A folder inside a category is one command with subcommands.
      for (const sub of subfolders(commandsPath)) {
        const dir = path.join(commandsPath, sub);
        try {
          const { command, problems } = await buildCommandFromFolder(dir);
          for (const problem of problems) logger.warn(`${emoji.warn} Skipped ${problem}`);
          if (command) register(command, dir);
        } catch (err) {
          logger.error(`${emoji.error} Failed to load command folder ${dir}: ${err.message}`);
        }
      }

      for (const file of jsFiles(commandsPath)) {
        const filePath = path.join(commandsPath, file);

        try {
          const command = await importDefault(filePath);

          const problems = validateCommand(command);
          if (problems.length) {
            logger.warn(`${emoji.warn} Skipped command at ${filePath}: ${problems.join("; ")}`);
            continue;
          }

          register(command, filePath);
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
