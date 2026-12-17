import { SlashCommandBuilder } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Replies with Pong! and the bot latency.'),

  // Errors thrown here are caught in interactionCreate and sent to the central error handler.
  async execute(client, interaction) {
    const start = Date.now();
    await interaction.deferReply();

    const roundTrip = Date.now() - start;
    const websocket = Math.round(client.ws.ping);

    await interaction.editReply(
      `🏓 Pong! Round trip: **${roundTrip} ms** · WebSocket: **${websocket >= 0 ? `${websocket} ms` : 'n/a'}**`
    );
  },
};
