import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from "discord.js";
import generator from "generate-password";
import { botConfig } from "../../bot/config.js";
import { frameworkText } from "../../bot/i18n.js";
import { respond } from "../../bot/reply.js";

export default {
  name: "errorHandler",
  async execute(client, err, command, interaction) {
    console.error("❌ Error occurred:", err);

    // `errors`, `messages.error` and `logging.channels.errors` in config/bot.yml
    const { supportUrl, ephemeral, color, codeLength } = botConfig.errors;
    // In the user's language when src/locales has it, else `messages.error` in config/bot.yml.
    const text = Object.fromEntries(
      Object.keys(botConfig.messages.error).map((key) => [key, frameworkText(interaction, `error.${key}`)])
    );

    const errorCode = generator.generate({
      length: codeLength,
      numbers: true,
    });

    const errorEmbed = new EmbedBuilder()
      .setTitle(`🚨 Error Code: ${errorCode}`)
      .setColor(color)
      .addFields(
        {
          name: "✅ Guild",
          value: `${interaction.guild?.name || "Unknown"} (${interaction.guild?.id || "N/A"})`,
        },
        {
          name: "💻 Command/ID",
          value: `${command || "Unknown"}`,
        },
        {
          name: "💬 Error Message",
          value: `\`\`${(err?.message || "No message").slice(0, 1000)}\`\``,
        },
        {
          name: "📃 Stack Trace",
          value: `\`\`${err?.stack?.slice(0, 1018) || "No stack trace available"}\`\``,
        }
      )
      .setTimestamp();

    const userEmbed = new EmbedBuilder()
      .setTitle(text.title)
      .setColor(color)
      .setDescription(text.description)
      .addFields(
        {
          name: text.codeLabel,
          value: `\`${errorCode}\``,
          inline: true,
        },
        {
          name: text.helpLabel,
          value: supportUrl ? text.helpWithSupport : text.help,
          inline: true,
        }
      );

    // Support button only when errors.supportUrl is set
    const components = supportUrl
      ? [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel(text.supportButton).setURL(supportUrl).setStyle(ButtonStyle.Link)
          ),
        ]
      : [];

    // Notify the user
    try {
      await respond(interaction, { embeds: [userEmbed], components }, { ephemeral });
    } catch (userReplyErr) {
      console.warn("⚠️ Failed to notify user:", userReplyErr.message);
    }

    // Log to the error channel, if one is configured
    const errorChannelId = botConfig.logging.channels.errors;
    if (!errorChannelId) return;

    const channel = await client.channels.fetch(errorChannelId).catch(() => null);
    if (!channel?.isTextBased()) {
      console.warn(`⚠️ Error log channel (${errorChannelId}) is not a text channel the bot can see.`);
      return;
    }
    try {
      await channel.send({ embeds: [errorEmbed] });
    } catch (sendErr) {
      console.error("❌ Failed to send to error log channel:", sendErr.message);
    }
  },
};
