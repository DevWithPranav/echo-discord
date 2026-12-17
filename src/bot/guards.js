import { PermissionFlagsBits, PermissionsBitField, Team, time, TimestampStyles } from "discord.js";
import { botConfig, formatMessage } from "./config.js";

const PERMISSION_NAMES = Object.keys(PermissionFlagsBits);
const PERMISSION_FIELDS = ["userPermissions", "botPermissions", "requiredPermissions"];

/**
 * Checks the optional rules a command or component file can declare:
 *   cooldown: 5                         seconds per user
 *   userPermissions: ["ManageGuild"]    the user needs these
 *   botPermissions: ["ManageRoles"]     the bot needs these (requiredPermissions is the old name)
 *   guildOnly: true                     not in DMs
 *   ownerOnly: true                     only `ownerIds` from config/bot.yml
 * @returns {string[]} problems, empty when the file is fine
 */
export function validateGuards(module) {
  const problems = [];
  for (const field of PERMISSION_FIELDS) {
    const value = module[field];
    if (value === undefined) continue;
    if (!Array.isArray(value)) {
      problems.push(`${field} must be a list of permission names`);
      continue;
    }
    const unknown = value.filter((name) => !PERMISSION_NAMES.includes(name));
    if (unknown.length) problems.push(`unknown permission(s) in ${field}: ${unknown.join(", ")}`);
  }
  if (module.cooldown !== undefined && !(typeof module.cooldown === "number" && Number.isFinite(module.cooldown) && module.cooldown >= 0)) {
    problems.push("cooldown must be a number of seconds (0 or more)");
  }
  for (const field of ["guildOnly", "ownerOnly"]) {
    if (module[field] !== undefined && typeof module[field] !== "boolean") problems.push(`${field} must be true or false`);
  }
  return problems;
}

// "<key>:<userId>" → time (ms) the user may use it again. Per process, so per shard.
const cooldowns = new Map();

export function resetCooldowns() {
  cooldowns.clear();
}

let applicationOwners;

/** The configured ownerIds, or else the application's owner / team members (fetched once). */
async function resolveOwnerIds(client, config) {
  if (config.ownerIds.length) return config.ownerIds;
  applicationOwners ??= client.application
    .fetch()
    .then((app) => (app.owner instanceof Team ? [...app.owner.members.keys()] : app.owner ? [app.owner.id] : []))
    .catch((err) => {
      applicationOwners = undefined; // try again next time
      throw err;
    });
  return applicationOwners;
}

/**
 * Runs the rules of a command or component before it executes.
 * @param {object} options
 * @param {string} options.key       What the cooldown is tracked under (command key or customId pattern).
 * @param {string} options.label     How users see it in messages, e.g. "`/ping`" or "this button".
 * @param {number} [options.defaultCooldown]  Used when the module has no `cooldown` of its own.
 * @returns {Promise<string|null>} the message to show the user, or null when it may run
 */
export async function checkGuards(client, interaction, module, { key, label, defaultCooldown = 0, config = botConfig, now = Date.now() }) {
  const text = config.messages;

  if (module.ownerOnly) {
    const owners = await resolveOwnerIds(client, config);
    if (!owners.includes(interaction.user.id)) return formatMessage(text.ownerOnly, { command: label });
  }

  const userPermissions = module.userPermissions ?? [];
  const botPermissions = [...new Set([...(module.botPermissions ?? []), ...(module.requiredPermissions ?? [])])];

  // Permissions only exist in servers, so a file that needs any is server-only too.
  if ((module.guildOnly || userPermissions.length || botPermissions.length) && !interaction.inGuild()) {
    return formatMessage(text.guildOnly, { command: label });
  }

  if (userPermissions.length) {
    const has = interaction.memberPermissions ?? new PermissionsBitField(0n);
    const missing = userPermissions.filter((name) => !has.has(PermissionFlagsBits[name]));
    if (missing.length) return formatMessage(text.userMissingPermissions, { command: label, permissions: missing.join(", ") });
  }

  if (botPermissions.length) {
    // appPermissions includes channel overrides; fall back to the bot's server-wide permissions.
    const has = interaction.appPermissions ?? interaction.guild?.members?.me?.permissions ?? new PermissionsBitField(0n);
    const missing = botPermissions.filter((name) => !has.has(PermissionFlagsBits[name]));
    if (missing.length) return formatMessage(text.botMissingPermissions, { command: label, permissions: missing.join(", ") });
  }

  const seconds = module.cooldown ?? defaultCooldown;
  if (seconds > 0) {
    const id = `${key}:${interaction.user.id}`;
    const readyAt = cooldowns.get(id) ?? 0;
    if (readyAt > now) {
      return formatMessage(text.cooldown, {
        command: label,
        retry: time(new Date(readyAt), TimestampStyles.RelativeTime),
        seconds: Math.ceil((readyAt - now) / 1000),
      });
    }
    cooldowns.set(id, now + seconds * 1000);
    setTimeout(() => cooldowns.get(id) === now + seconds * 1000 && cooldowns.delete(id), seconds * 1000).unref();
  }

  return null;
}
