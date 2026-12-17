import client from "../../bot/botClientOptions.js";
import logger from "../../logger.js";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import colors from "colors";
import { botConfig } from "../../bot/config.js";
import { validateGuards } from "../../bot/guards.js";
import { ComponentRegistry, compileCustomId } from "../../bot/registry.js";

const emoji = {
  load: "📦",
  success: "✅",
  warn: "⚠️",
  error: "❌",
  system: "🧩 ",
};

// Buttons, select menus and modals, matched by customId (exact, "{param}" template or RegExp).
client.components = new ComponentRegistry();

/** Checks a component file; returns the problems found (empty when it can be loaded). */
export function validateComponent(component) {
  if (!component || component.customId === undefined || typeof component.execute !== "function") {
    return ['missing "customId" or "execute()"'];
  }
  try {
    compileCustomId(component.customId);
  } catch (err) {
    return [err.message];
  }
  return validateGuards(component);
}

const loadComponents = async () => {
  console.log(`${emoji.system} System`.cyan, ">>".blue, "Loading Components...".green);

  const basePath = botConfig.paths.components; // `paths.components` in config/bot.yml

  if (!fs.existsSync(basePath)) {
    console.log(`${emoji.warn} System`.cyan, ">>".blue, "Components folder not found.".yellow);
    return;
  }

  client.components.clear();
  const folders = fs.readdirSync(basePath);

  for (const folder of folders) {
    const folderPath = path.join(basePath, folder);
    if (!fs.lstatSync(folderPath).isDirectory()) {
      logger.warn(`${emoji.warn} Skipping ${folderPath} — not a directory`);
      continue;
    }

    const componentFiles = fs.readdirSync(folderPath).filter(f => f.endsWith(".js"));

    for (const file of componentFiles) {
      const filePath = path.join(folderPath, file);

      try {
        const imported = await import(pathToFileURL(filePath).href);
        const component = imported?.default;

        const problems = validateComponent(component);
        if (problems.length) {
          logger.warn(`${emoji.warn} Skipped component at ${filePath}: ${problems.join("; ")}`);
          continue;
        }

        const replaced = client.components.add(component);
        if (replaced !== undefined) {
          logger.warn(`${emoji.warn} Two components use customId ${replaced}; ${filePath} replaces the first one.`);
        }
        console.log(
          `${emoji.success} Loaded component: ${String(component.customId)}`.green
        );
      } catch (err) {
        logger.error(`${emoji.error} Failed to load component at ${filePath}: ${err.message}`);
      }
    }
  }

  const total = client.components.size;
  console.log(
    `${emoji.load} Components loaded: ${total} ${total === 0 ? "(⚠️ none)" : ""}`.green
  );
  console.log("\u001b[0m");
};

export default loadComponents;
