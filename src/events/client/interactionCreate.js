import { ApplicationCommandType, Events } from 'discord.js';
import errorHandler from './errCreate.js';
import logger from '../../logger.js';
import { botConfig } from '../../bot/config.js';
import { frameworkText } from '../../bot/i18n.js';
import { respond } from '../../bot/reply.js';
import { checkGuards } from '../../bot/guards.js';
import { commandKey } from '../../bot/registry.js';

export default {
  name: Events.InteractionCreate,
  async execute(interaction, client) {
    // Autocomplete can't show error messages, so it handles its own errors.
    if (interaction.isAutocomplete()) return handleAutocomplete(interaction, client);

    try {
      if (interaction.isChatInputCommand() || interaction.isContextMenuCommand()) {
        await handleCommand(interaction, client);
      } else if (interaction.isButton()) {
        await handleComponent(interaction, client, "button");
      } else if (interaction.isAnySelectMenu()) {
        await handleComponent(interaction, client, "select menu");
      } else if (interaction.isModalSubmit()) {
        await handleComponent(interaction, client, "modal");
      }
    } catch (error) {
      console.error("❌ Error handling interaction:", error);
      const id = interaction.commandName || interaction.customId || "Unknown";
      await errorHandler.execute(client, error, id, interaction);
    }
  }
};

/**
 * Finds the file that handles a command interaction. For a command built from a folder that is
 * the subcommand's file, checked against the command, its group and itself (in that order).
 * @returns {{ handler: object, layers: object[], name: string } | null}
 */
function resolveCommand(client, interaction) {
  const key = commandKey(interaction.commandType, interaction.commandName);
  const command = client.commands.get(key);
  if (!command) return null;
  if (!command.subcommands) {
    return { handler: command, layers: [{ module: command, key: `command:${key}`, defaultCooldown: botConfig.commands.defaultCooldown }], name: key };
  }

  const group = interaction.options.getSubcommandGroup(false);
  const route = group ? `${group} ${interaction.options.getSubcommand(false)}` : interaction.options.getSubcommand(false);
  const entry = command.subcommands.get(route);
  if (!entry) return null;

  const layers = [{ module: command, key: `command:${key}` }];
  if (entry.group) layers.push({ module: entry.group, key: `command:${key} ${group}` });
  layers.push({ module: entry.module, key: `command:${key} ${route}`, defaultCooldown: botConfig.commands.defaultCooldown });
  return { handler: entry.module, layers, name: `${key} ${route}` };
}

/** How a command is named in messages to users: "`/ticket open`" or "`Report user`". */
const commandLabel = (interaction) => {
  if (interaction.commandType !== ApplicationCommandType.ChatInput) return `\`${interaction.commandName}\``;
  const parts = [interaction.commandName, interaction.options?.getSubcommandGroup?.(false), interaction.options?.getSubcommand?.(false)];
  return `\`/${parts.filter(Boolean).join(" ")}\``;
};

async function handleCommand(interaction, client) {
  const resolved = resolveCommand(client, interaction);
  const label = commandLabel(interaction);

  if (!resolved) {
    console.warn(`⚠️ Command ${label} not found.`);
    return await sendErrorReply(interaction, frameworkText(interaction, "commandNotFound", { command: label.slice(1, -1).replace(/^\//, "") }));
  }

  const blocked = await checkGuards(client, interaction, resolved.layers, { label });
  if (blocked) return await sendErrorReply(interaction, blocked);

  try {
    await resolved.handler.execute(client, interaction);
  } catch (err) {
    console.error(`🔥 Error in command "${resolved.name}":`, err);
    throw err;
  }
}

async function handleAutocomplete(interaction, client) {
  const resolved = resolveCommand(client, interaction);
  const label = commandLabel(interaction);

  if (typeof resolved?.handler.autocomplete !== 'function') {
    logger.warn(`${label} has an autocomplete option but no autocomplete() function.`);
    return interaction.respond([]).catch(() => {});
  }

  try {
    await resolved.handler.autocomplete(client, interaction);
  } catch (err) {
    logger.error(`Autocomplete for ${label} failed: ${err.stack || err.message}`);
    if (!interaction.responded) await interaction.respond([]).catch(() => {});
  }
}

async function handleComponent(interaction, client, type) {
  const match = client.components.match(interaction.customId);

  if (!match) {
    console.warn(`⚠️ ${type} "${interaction.customId}" not found.`);
    return await sendErrorReply(
      interaction,
      frameworkText(interaction, "componentNotFound", { type, id: interaction.customId })
    );
  }

  const { component, params } = match;
  const blocked = await checkGuards(client, interaction, component, {
    key: `component:${String(component.customId)}`,
    label: `this ${type}`,
  });
  if (blocked) return await sendErrorReply(interaction, blocked);

  try {
    // params holds the {placeholders} from a customId like "ticket:close:{id}".
    await component.execute(interaction, params, client);
  } catch (err) {
    console.error(`🔥 Error in ${type} "${interaction.customId}":`, err);
    throw err;
  }
}

async function sendErrorReply(interaction, content) {
  try {
    await respond(interaction, { content }, { ephemeral: botConfig.errors.ephemeral });
  } catch (err) {
    console.error("⚠️ Failed to reply with error message:", err);
  }
}
