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
  npm run make:context   <name>      [-- --type user|message --category general]
  npm run make:component <customId>  [-- --kind button|select|modal --category buttons]
  npm run make:event     <EventName> [-- --once --category guild]
  npm run make:model     <Name>      [-- --table tickets]
Add --force to overwrite an existing file. Leave the name out to be asked.`;

const say = (message) => console.log("🧱 Make".cyan, ">>".blue, message);

async function ask(kind, values) {
  if (!process.stdin.isTTY) throw new Error(`Give a name, e.g. npm run make:${kind} example\n\n${USAGE}`);
  const { input, select, confirm } = await import("@inquirer/prompts");

  switch (kind) {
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
      once: { type: "boolean" },
      force: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [kind, name] = positionals;
  if (values.help || !PLANS[kind]) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 1);
  }

  const input = { ...values };
  if (name === undefined) await ask(kind, input);
  else if (kind === "component") input.customId = name;
  else if (kind === "event") input.event = name;
  else input.name = name;

  const config = loadBotConfig(); // normal settings, not the development ones
  const plan = PLANS[kind](input, { paths: config.paths, intents: config.client.intents });
  const shown = path.relative(PROJECT_ROOT, plan.file);

  if (fs.existsSync(plan.file) && !values.force) {
    throw new Error(`${shown} already exists. Add -- --force to overwrite it.`);
  }
  if (kind === "model") {
    const other = findModelDefinedElsewhere(config.paths.models, path.basename(plan.file, ".js"), plan.file);
    if (other) throw new Error(`${path.relative(PROJECT_ROOT, other)} already defines this model.`);
  }

  fs.mkdirSync(path.dirname(plan.file), { recursive: true });
  fs.writeFileSync(plan.file, plan.content);
  say(`Created ${shown}`.green);
  for (const note of plan.notes) console.log(`  ${note}`.grey);
}

main().catch((err) => {
  if (err?.name === "ExitPromptError") process.exit(130); // Ctrl+C in a prompt
  console.error("🧱 Make".cyan, ">>".blue, `❌ ${err.message}`.red);
  process.exit(1);
});
