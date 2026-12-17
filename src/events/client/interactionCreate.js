import { ApplicationCommandType, Events } from 'discord.js';
import errorHandler from './errCreate.js';
import logger from '../../logger.js';
import { botConfig, formatMessage } from '../../bot/config.js';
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

/** How a command is named in messages to users: "`/ping`" or "`Report user`". */
const commandLabel = (interaction) =>
  interaction.commandType === ApplicationCommandType.ChatInput ? `\`/${interaction.commandName}\`` : `\`${interaction.commandName}\``;

async function handleCommand(interaction, client) {
  const key = commandKey(interaction.commandType, interaction.commandName);
  const command = client.commands.get(key);
  const label = commandLabel(interaction);

  if (!command) {
    console.warn(`⚠️ Command "${key}" not found.`);
    return await sendErrorReply(interaction, formatMessage(botConfig.messages.commandNotFound, { command: interaction.commandName }));
  }

  const blocked = await checkGuards(client, interaction, command, {
    key: `command:${key}`,
    label,
    defaultCooldown: botConfig.commands.defaultCooldown,
  });
  if (blocked) return await sendErrorReply(interaction, blocked);

  try {
    await command.execute(client, interaction);
  } catch (err) {
    console.error(`🔥 Error in command "${key}":`, err);
    throw err;
  }
}

async function handleAutocomplete(interaction, client) {
  const command = client.commands.get(commandKey(ApplicationCommandType.ChatInput, interaction.commandName));

  if (typeof command?.autocomplete !== 'function') {
    logger.warn(`/${interaction.commandName} has an autocomplete option but no autocomplete() function.`);
    return interaction.respond([]).catch(() => {});
  }

  try {
    await command.autocomplete(client, interaction);
  } catch (err) {
    logger.error(`Autocomplete for /${interaction.commandName} failed: ${err.stack || err.message}`);
    if (!interaction.responded) await interaction.respond([]).catch(() => {});
  }
}

async function handleComponent(interaction, client, type) {
  const match = client.components.match(interaction.customId);

  if (!match) {
    console.warn(`⚠️ ${type} "${interaction.customId}" not found.`);
    return await sendErrorReply(
      interaction,
      formatMessage(botConfig.messages.componentNotFound, { type, id: interaction.customId })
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
