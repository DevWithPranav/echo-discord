// File templates for `npm run make:*`. Each plan function checks the input and returns
// { file, content, notes } without touching the disk, so they are easy to test.
import path from "node:path";
import YAML from "yaml";
import { Events, Locale } from "discord.js";
import { compileCustomId } from "../bot/registry.js";
import { validateTask } from "../bot/tasks.js";
import { PROJECT_ROOT } from "../database/config.js";

const q = (text) => JSON.stringify(text); // a safe JS string literal

/** "Report User!" → "report-user", "ticket:close:{id}" → "ticket-close" */
export function toFileName(text) {
  const slug = String(text)
    .replace(/\{\w+\}/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "handler";
}

/** An import path from one folder to a file, always starting with ./ or ../ and using forward slashes. */
const importPath = (fromDir, toFile) => {
  const relative = path.relative(fromDir, toFile).split(path.sep).join("/");
  return relative.startsWith(".") ? relative : `./${relative}`;
};

const RULES_HINT = `  // Optional rules (see "Command rules" in the README):
  // cooldown: 5,                        // seconds per user
  // userPermissions: ["ManageGuild"],   // the user needs these
  // botPermissions: ["SendMessages"],   // the bot needs these
  // guildOnly: true,                    // not in DMs
  // ownerOnly: true,                    // only ownerIds from config/bot.yml
`;

const SLASH_NAME = /^[-_\p{Ll}\p{Lo}\p{N}]{1,32}$/u;

export function planCommand({ name, description, category = "general" }, { paths }) {
  const commandName = String(name ?? "").trim().toLowerCase();
  if (!SLASH_NAME.test(commandName)) {
    throw new Error(`"${name}" can't be a slash command name: use 1–32 lowercase letters, numbers, - or _ (no spaces).`);
  }
  const text = String(description ?? "").trim() || `Describe what /${commandName} does`;
  if (text.length > 100) throw new Error("The description can be at most 100 characters.");

  return {
    file: path.join(paths.commands, toFileName(category), `${toFileName(commandName)}.js`),
    content: `import { SlashCommandBuilder } from "discord.js";

export default {
  data: new SlashCommandBuilder()
    .setName(${q(commandName)})
    .setDescription(${q(text)}),

${RULES_HINT}
  // Errors thrown here are reported by the central error handler.
  async execute(client, interaction) {
    await interaction.reply(${q(`Hello from /${commandName}!`)});
  },
};
`,
    notes: [`/${commandName} is registered with Discord the next time the bot starts.`],
  };
}

/**
 * A subcommand in a command folder. Also plans the folder's _command.js (and _group.js), which
 * the CLI only writes when they don't exist yet.
 */
export function planSubcommand({ command, name, group, description, category = "general" }, { paths }) {
  const check = (value, what) => {
    const text = String(value ?? "").trim().toLowerCase();
    if (!SLASH_NAME.test(text)) throw new Error(`"${value}" can't be a ${what} name: use 1–32 lowercase letters, numbers, - or _ (no spaces).`);
    return text;
  };
  const commandName = check(command, "command");
  const subName = check(name, "subcommand");
  const groupName = group === undefined ? null : check(group, "group");
  const text = String(description ?? "").trim() || `Describe what /${[commandName, groupName, subName].filter(Boolean).join(" ")} does`;
  if (text.length > 100) throw new Error("The description can be at most 100 characters.");

  const dir = path.join(paths.commands, toFileName(category), toFileName(commandName));
  const subDir = groupName ? path.join(dir, toFileName(groupName)) : dir;
  const full = `/${[commandName, groupName, subName].filter(Boolean).join(" ")}`;

  const files = [
    {
      file: path.join(dir, "_command.js"),
      optional: true,
      content: `import { SlashCommandBuilder } from "discord.js";

// /${commandName}: every .js file in this folder is one of its subcommands,
// and every subfolder with a _group.js is a subcommand group.
export default {
  data: new SlashCommandBuilder()
    .setName(${q(commandName)})
    .setDescription(${q(`Describe what /${commandName} is for`)}),

  // Rules here apply to every subcommand (see "Command rules" in the README), e.g.
  // guildOnly: true,
};
`,
    },
  ];
  if (groupName) {
    files.push({
      file: path.join(subDir, "_group.js"),
      optional: true,
      content: `import { SlashCommandSubcommandGroupBuilder } from "discord.js";

// /${commandName} ${groupName} ...: every .js file in this folder is a subcommand of this group.
export default {
  data: new SlashCommandSubcommandGroupBuilder()
    .setName(${q(groupName)})
    .setDescription(${q(`Describe the ${groupName} commands`)}),

  // Rules here apply to every subcommand in the group, e.g.
  // userPermissions: ["ManageGuild"],
};
`,
    });
  }
  files.push({
    file: path.join(subDir, `${toFileName(subName)}.js`),
    content: `import { SlashCommandSubcommandBuilder } from "discord.js";

export default {
  data: new SlashCommandSubcommandBuilder()
    .setName(${q(subName)})
    .setDescription(${q(text)}),

${RULES_HINT}
  async execute(client, interaction) {
    await interaction.reply(${q(`Hello from ${full}!`)});
  },
};
`,
  });

  return { files, notes: [`${full} is registered with Discord the next time the bot starts.`] };
}

export function planContextMenu({ name, type = "user", category = "general" }, { paths }) {
  const menuName = String(name ?? "").trim();
  if (menuName.length < 1 || menuName.length > 32) throw new Error("A context menu name must be 1–32 characters.");
  const kind = String(type).toLowerCase();
  if (kind !== "user" && kind !== "message") throw new Error(`--type must be "user" or "message" (got "${type}").`);

  const isUser = kind === "user";
  const target = isUser
    ? `    const user = interaction.targetUser;\n    await interaction.reply({ content: \`You picked \${user.tag}.\`, flags: MessageFlags.Ephemeral });`
    : `    const message = interaction.targetMessage;\n    await interaction.reply({ content: \`You picked a message from \${message.author.tag}.\`, flags: MessageFlags.Ephemeral });`;

  return {
    file: path.join(paths.commands, toFileName(category), `${toFileName(menuName)}.js`),
    content: `import { ApplicationCommandType, ContextMenuCommandBuilder, MessageFlags } from "discord.js";

// Shown when you right-click a ${kind} → Apps → ${menuName}
export default {
  data: new ContextMenuCommandBuilder()
    .setName(${q(menuName)})
    .setType(ApplicationCommandType.${isUser ? "User" : "Message"}),

${RULES_HINT}
  async execute(client, interaction) {
${target}
  },
};
`,
    notes: [`"${menuName}" appears in the ${kind} Apps menu the next time the bot starts.`],
  };
}

const COMPONENT_KINDS = {
  button: { folder: "buttons", builder: "ButtonBuilder", label: "button" },
  select: { folder: "select-menus", builder: "StringSelectMenuBuilder", label: "select menu" },
  modal: { folder: "modals", builder: "ModalBuilder", label: "modal" },
};

export function planComponent({ customId, kind = "button", category }, { paths }) {
  const id = String(customId ?? "").trim();
  if (!id) throw new Error("A component needs a customId, e.g. confirm or ticket:close:{id}.");
  if (id.length > 100) throw new Error("A customId can be at most 100 characters (a Discord limit).");
  compileCustomId(id); // throws on invalid templates
  const settings = COMPONENT_KINDS[String(kind).toLowerCase()];
  if (!settings) throw new Error(`--kind must be one of ${Object.keys(COMPONENT_KINDS).join(", ")} (got "${kind}").`);

  const params = [...id.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
  const paramsArg = params.length ? `{ ${params.join(", ")} }` : "params";
  const exampleId = params.length ? `\`${id.replace(/\{(\w+)\}/g, "${$1}")}\`` : q(id);
  const shown = params.length ? params.map((param) => `${param}: \${${param}}`).join(", ") : "";

  const body = {
    button: `    await interaction.reply({ content: \`Button clicked${shown ? ` (${shown})` : ""}.\`, flags: MessageFlags.Ephemeral });`,
    select: `    const [choice] = interaction.values;\n    await interaction.reply({ content: \`You chose \${choice}${shown ? ` (${shown})` : ""}.\`, flags: MessageFlags.Ephemeral });`,
    modal: `    // Read the inputs by the customId you gave each TextInputBuilder:\n    // const text = interaction.fields.getTextInputValue("your-input-id");\n    await interaction.reply({ content: \`Form received${shown ? ` (${shown})` : ""}.\`, flags: MessageFlags.Ephemeral });`,
  }[String(kind).toLowerCase()];

  return {
    file: path.join(paths.components, toFileName(category ?? settings.folder), `${toFileName(id)}.js`),
    content: `import { MessageFlags } from "discord.js";

// Handles every ${settings.label} created with:
//   new ${settings.builder}().setCustomId(${exampleId})
export default {
  customId: ${q(id)},

  // The same optional rules as commands work here (cooldown, userPermissions, ...).

  async execute(interaction, ${paramsArg}, client) {
${body}
  },
};
`,
    notes: [`Create the ${settings.label} with .setCustomId(${exampleId}); this file handles it from the next start.`],
  };
}

// Argument names for common events, so the template reads naturally. Others get (...args).
const EVENT_ARGS = {
  ClientReady: ["readyClient"],
  GuildCreate: ["guild"], GuildDelete: ["guild"], GuildUpdate: ["oldGuild", "newGuild"],
  GuildMemberAdd: ["member"], GuildMemberRemove: ["member"], GuildMemberUpdate: ["oldMember", "newMember"],
  GuildBanAdd: ["ban"], GuildBanRemove: ["ban"],
  MessageCreate: ["message"], MessageDelete: ["message"], MessageUpdate: ["oldMessage", "newMessage"],
  MessageReactionAdd: ["reaction", "user"], MessageReactionRemove: ["reaction", "user"],
  ChannelCreate: ["channel"], ChannelDelete: ["channel"], ChannelUpdate: ["oldChannel", "newChannel"],
  ThreadCreate: ["thread", "newlyCreated"], ThreadDelete: ["thread"],
  RoleCreate: ["role"], RoleDelete: ["role"], RoleUpdate: ["oldRole", "newRole"],
  VoiceStateUpdate: ["oldState", "newState"], PresenceUpdate: ["oldPresence", "newPresence"],
  InviteCreate: ["invite"], InviteDelete: ["invite"],
  InteractionCreate: ["interaction"], Error: ["error"], Warn: ["message"], Debug: ["message"],
};

// Intents an event needs; checked against client.intents in config/bot.yml.
export const EVENT_INTENTS = {
  GuildMemberAdd: ["GuildMembers"], GuildMemberRemove: ["GuildMembers"], GuildMemberUpdate: ["GuildMembers"],
  GuildBanAdd: ["GuildModeration"], GuildBanRemove: ["GuildModeration"],
  MessageCreate: ["GuildMessages"], MessageDelete: ["GuildMessages"], MessageUpdate: ["GuildMessages"],
  MessageReactionAdd: ["GuildMessageReactions"], MessageReactionRemove: ["GuildMessageReactions"],
  VoiceStateUpdate: ["GuildVoiceStates"], PresenceUpdate: ["GuildPresences"],
  InviteCreate: ["GuildInvites"], InviteDelete: ["GuildInvites"],
};

/** Finds an event by its Events key ("GuildCreate") or value ("guildCreate"), ignoring case. */
export function findEvent(name) {
  const wanted = String(name ?? "").trim().toLowerCase();
  return Object.keys(Events).find((key) => key.toLowerCase() === wanted || String(Events[key]).toLowerCase() === wanted);
}

export function planEvent({ event, once = false, category }, { paths, intents = [] }) {
  const key = findEvent(event);
  if (!key) {
    const close = Object.keys(Events).filter((k) => k.toLowerCase().includes(String(event ?? "").toLowerCase().slice(0, 5)));
    throw new Error(`"${event}" is not a discord.js event.${close.length ? ` Did you mean ${close.slice(0, 5).join(", ")}?` : ""}`);
  }
  const args = EVENT_ARGS[key];
  const folder = category ?? (key.match(/^[A-Z][a-z]+/)?.[0] ?? "client").toLowerCase();
  const dir = path.join(paths.events, toFileName(folder));
  const logger = importPath(dir, path.join(PROJECT_ROOT, "src", "logger.js"));

  const notes = [];
  if (key === "InteractionCreate") {
    notes.push("The framework already routes interactions to commands and components; this runs in addition to it.");
  }
  const missing = (EVENT_INTENTS[key] ?? []).filter((intent) => !intents.includes(intent));
  if (missing.length) notes.push(`${key} needs the ${missing.join(", ")} intent: add it under client.intents in config/bot.yml.`);
  if (key === "MessageCreate" && !intents.includes("MessageContent")) {
    notes.push("To read message text, also add the privileged MessageContent intent (and enable it in the Developer Portal).");
  }
  notes.push(`The listener is registered the next time the bot starts.`);

  return {
    file: path.join(dir, `${toFileName(Events[key])}.js`),
    content: `import { Events } from "discord.js";
import logger from ${q(logger)};

export default {
  name: Events.${key},
  once: ${once ? "true" : "false"}, // true = run only the first time

  async execute(${args ? args.join(", ") : "...args"}, client) {
    logger.debug(${q(`${Events[key]} received`)});
  },
};
`,
    notes,
  };
}

export function planModel({ name, table }, { paths }) {
  const raw = String(name ?? "").trim();
  const modelName = raw.charAt(0).toUpperCase() + raw.slice(1);
  if (!/^[A-Z][A-Za-z0-9]{0,63}$/.test(modelName)) {
    throw new Error(`"${name}" can't be a model name: use letters and numbers, starting with a letter (e.g. Ticket).`);
  }
  if (table !== undefined && !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(table)) {
    throw new Error(`"${table}" can't be a table name: use letters, numbers and _.`);
  }
  const index = importPath(paths.models, path.join(PROJECT_ROOT, "src", "database", "index.js"));

  return {
    file: path.join(paths.models, `${modelName}.js`),
    content: `import { defineModel } from ${q(index)};

/**
 * Every record also gets \`id\`, \`createdAt\` and \`updatedAt\` automatically.
 * Field types: string, text, number, integer, boolean, date, json
 * Field options: required, unique, index, default (value or function), length (string only)
 *
 * Use it anywhere:
 *   import ${modelName} from ${q(`<path to>/${modelName}.js`)};
 *   await ${modelName}.create({ name: "example" });
 */
export default defineModel(${q(modelName)}, {
  name: { type: "string", required: true },
}${table ? `, { table: ${q(table)} }` : ""});
`,
    notes: ["The table is created (or new columns are added) the next time the bot starts with a database configured."],
  };
}

/** A scheduled task: --every 1h, or --cron "0 9 * * *" (default: every hour). */
export function planTask({ name, every, cron }, { paths }) {
  const taskName = toFileName(name ?? "");
  if (!name || taskName === "handler") throw new Error("A task needs a name, e.g. daily-report.");
  if (every !== undefined && cron !== undefined) throw new Error("Use either --every or --cron, not both.");
  const timing = cron !== undefined ? { schedule: String(cron) } : { every: every ?? "1h" };
  const problems = validateTask({ ...timing, execute() {} });
  if (problems.length) throw new Error(problems.join("; "));

  const timingLine = timing.schedule !== undefined
    ? `  schedule: ${q(timing.schedule)}, // cron: minute hour day-of-month month day-of-week`
    : `  every: ${q(String(timing.every))}, // 30s, 5m, 1h, 1d ... (or a cron \`schedule\` like "0 9 * * *")`;

  return {
    file: path.join(paths.tasks, `${taskName}.js`),
    content: `import logger from ${q(importPath(paths.tasks, path.join(PROJECT_ROOT, "src", "logger.js")))};

export default {
${timingLine}
  // timezone: "Europe/Berlin",  // for cron schedules; default: tasks.timezone in config/bot.yml
  // runOnStart: true,           // also run once when the bot comes online
  // allShards: true,            // run on every shard, not only the first

  // Runs while the bot is online. A run is skipped if the previous one hasn't finished.
  async execute(client) {
    logger.info(${q(`Task ${taskName} ran`)});
  },
};
`,
    notes: [`Runs ${timing.schedule !== undefined ? `on "${timing.schedule}"` : `every ${timing.every}`} once the bot is online. Run it now from code with client.tasks.run("${taskName}").`],
  };
}

const LOCALE_FILE_NAMES = [...new Set(Object.values(Locale).flatMap((locale) => [locale, locale.split("-")[0]]))];

/** A translation file, prefilled with the framework's texts (from config/bot.yml) to translate. */
export function planLocale({ locale }, { paths, messages }) {
  const name = LOCALE_FILE_NAMES.find((candidate) => candidate.toLowerCase() === String(locale ?? "").trim().toLowerCase());
  if (!name) throw new Error(`"${locale}" is not a Discord locale. Use one of: ${LOCALE_FILE_NAMES.join(", ")}`);
  const covers = name.includes("-") ? name : Object.values(Locale).filter((value) => value.split("-")[0] === name).join(", ");

  return {
    file: path.join(paths.locales, `${name}.yml`),
    content: `# Texts for users whose Discord language is ${covers}.
# Your own texts: add keys here and use them with t(interaction, "key", { values }):
#   import { t } from "<path to>/src/bot/i18n.js";
#   await interaction.reply(t(interaction, "greeting", { name: interaction.user.username }));
#
# greeting: "Hello, {name}!"
# tickets:
#   opened: "Ticket {id} opened."     # t(interaction, "tickets.opened", { id })

# The framework's own texts. Translate them, or delete any line to keep the text from config/bot.yml.
# Keep the {placeholders} as they are.
${YAML.stringify({ messages }, { lineWidth: 0 })}`,
    notes: [`Users with ${covers} get these texts from the next start.`],
  };
}

export const PLANS = {
  task: planTask,
  locale: planLocale,
  command: planCommand,
  subcommand: planSubcommand,
  context: planContextMenu,
  component: planComponent,
  event: planEvent,
  model: planModel,
};
