import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import colors from "colors";
import client from "../../bot/botClientOptions.js";
import logger from "../../logger.js";
import { botConfig } from "../../bot/config.js";
import { TaskScheduler, validateTask } from "../../bot/tasks.js";

/** Task files: src/tasks/*.js and one level of subfolders (src/tasks/<category>/*.js). */
function taskFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.endsWith(".js")) files.push(full);
    if (entry.isDirectory()) {
      files.push(...fs.readdirSync(full).filter((name) => name.endsWith(".js")).map((name) => path.join(full, name)));
    }
  }
  return files.sort();
}

/** Loads the task files into client.tasks; they start once the bot is online. */
const loadTasks = async () => {
  client.tasks = new TaskScheduler({ timezone: botConfig.tasks.timezone, logger });
  const dir = botConfig.paths.tasks; // `paths.tasks` in config/bot.yml
  if (!botConfig.tasks.enabled || !fs.existsSync(dir)) return client.tasks;

  for (const file of taskFiles(dir)) {
    try {
      const task = (await import(pathToFileURL(file).href)).default;
      const problems = validateTask(task);
      if (problems.length) {
        logger.warn(`⚠️ Skipped task at ${file}: ${problems.join("; ")}`);
        continue;
      }
      const name = task.name?.trim() || path.basename(file, ".js");
      if (!client.tasks.add(name, task)) {
        logger.warn(`⚠️ Skipped task at ${file}: another task is already named "${name}"`);
        continue;
      }
      const when = task.schedule !== undefined ? `cron "${task.schedule}"` : `every ${task.every}`;
      console.log(`⏱️ Loaded task: ${name} (${when})`.green);
    } catch (err) {
      logger.error(`❌ Failed to load task at ${file}: ${err.message}`);
    }
  }
  return client.tasks;
};

export default loadTasks;
