// Creates starter files: npm run make:<command|context|component|event|model> [name] [-- options]
// Leave the name out to be asked for everything.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import "colors";
import { PROJECT_ROOT } from "../database/config.js";
import { loadBotConfig } from "../bot/config.js";
import { PLANS } from "./templates.js";

const USAGE = `Usage:
  npm run make:command   <name>      [-- --description "..." --category general]
  npm run make:subcommand <command> <name> [-- --group <group> --description "..."]
  npm run make:context   <name>      [-- --type user|message --category general]
  npm run make:component <customId>  [-- --kind button|select|modal --category buttons]
  npm run make:event     <EventName> [-- --once --category guild]
  npm run make:model     <Name>      [-- --table tickets]
  npm run make:locale    <locale>    (a Discord locale like de, es-ES or pt-BR)
  npm run make:task      <name>      [-- --every 1h | --cron "0 9 * * *"]
Add --force to overwrite an existing file. Leave the name out to be asked.`;

const say = (message) => console.log("🧱 Make".cyan, ">>".blue, message);

async function ask(kind, values) {
  if (!process.stdin.isTTY) throw new Error(`Give a name, e.g. npm run make:${kind} example\n\n${USAGE}`);
  const { input, select, confirm } = await import("@inquirer/prompts");

  switch (kind) {
    case "subcommand":
      values.command = await input({ message: "Command (e.g. ticket):" });
      values.name = await input({ message: "Subcommand (e.g. open):" });
      values.group ??= (await input({ message: "Group (optional, e.g. admin):" })).trim() || undefined;
      break;
    case "command":
      values.name = await input({ message: "Command name (lowercase, e.g. ping):" });
      values.description ??= await input({ message: "Description:", default: `Describe what /${values.name} does` });
      break;
    case "context":
      values.name = await input({ message: 'Menu name (e.g. "Report user"):' });
      values.type ??= await select({ message: "Right-click on a:", choices: [{ value: "user" }, { value: "message" }] });
      break;
    case "component":
      values.customId = await input({ message: "customId (e.g. confirm or ticket:close:{id}):" });
      values.kind ??= await select({ message: "Kind:", choices: [{ value: "button" }, { value: "select" }, { value: "modal" }] });
      break;
    case "event":
      values.event = await input({ message: "Event (e.g. GuildMemberAdd or guildMemberAdd):" });
      values.once ??= await confirm({ message: "Run only the first time it fires?", default: false });
      break;
    case "model":
      values.name = await input({ message: "Model name (e.g. Ticket):" });
      break;
    case "task":
      values.name = await input({ message: "Task name (e.g. daily-report):" });
      if (values.every === undefined && values.cron === undefined) {
        values.every = await input({ message: 'Run every (e.g. 30s, 5m, 1h, 1d), or leave empty for a cron schedule:' });
        if (!values.every.trim()) {
          delete values.every;
          values.cron = await input({ message: 'Cron schedule (e.g. "0 9 * * *" = daily at 09:00):' });
        }
      }
      break;
    case "locale":
      values.locale = await input({ message: "Discord locale (e.g. de, es-ES, pt-BR):" });
      break;
  }
}

/** Checks the other model files for a model with the same name (defineModel would fail at startup). */
function findModelDefinedElsewhere(modelsDir, name, file) {
  if (!fs.existsSync(modelsDir)) return null;
  const pattern = new RegExp(`defineModel\\(\\s*["'\`]${name}["'\`]`);
  return fs
    .readdirSync(modelsDir)
    .map((entry) => path.join(modelsDir, entry))
    .find((other) => other !== file && other.endsWith(".js") && pattern.test(fs.readFileSync(other, "utf8")));
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      description: { type: "string" },
      category: { type: "string" },
      type: { type: "string" },
      kind: { type: "string" },
      table: { type: "string" },
      group: { type: "string" },
      every: { type: "string" },
      cron: { type: "string" },
      once: { type: "boolean" },
      force: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [kind, ...names] = positionals;
  const name = names[0];
  if (values.help || !PLANS[kind]) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 1);
  }

  const input = { ...values };
  if (name === undefined || (kind === "subcommand" && names.length < 2)) await ask(kind, input);
  else if (kind === "subcommand") [input.command, input.name] = names;
  else if (kind === "component") input.customId = name;
  else if (kind === "event") input.event = name;
  else if (kind === "locale") input.locale = name;
  else input.name = name;

  const config = loadBotConfig(); // normal settings, not the development ones
  const plan = PLANS[kind](input, { paths: config.paths, intents: config.client.intents, messages: config.messages });
  // Most plans are one file; optional files (like a command folder's _command.js) are only written when missing.
  const files = (plan.files ?? [{ file: plan.file, content: plan.content }]).filter((entry) => !(entry.optional && fs.existsSync(entry.file)));

  for (const entry of files) {
    if (fs.existsSync(entry.file) && !values.force) {
      throw new Error(`${path.relative(PROJECT_ROOT, entry.file)} already exists. Add -- --force to overwrite it.`);
    }
  }
  if (kind === "model") {
    const other = findModelDefinedElsewhere(config.paths.models, path.basename(plan.file, ".js"), plan.file);
    if (other) throw new Error(`${path.relative(PROJECT_ROOT, other)} already defines this model.`);
  }

  for (const entry of files) {
    fs.mkdirSync(path.dirname(entry.file), { recursive: true });
    fs.writeFileSync(entry.file, entry.content);
    say(`Created ${path.relative(PROJECT_ROOT, entry.file)}`.green);
  }
  for (const note of plan.notes) console.log(`  ${note}`.grey);
}

main().catch((err) => {
  if (err?.name === "ExitPromptError") process.exit(130); // Ctrl+C in a prompt
  console.error("🧱 Make".cyan, ">>".blue, `❌ ${err.message}`.red);
  process.exit(1);
});
