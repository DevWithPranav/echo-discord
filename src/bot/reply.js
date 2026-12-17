import { MessageFlags } from "discord.js";

/**
 * Answers an interaction whatever state it is in: replies, edits the deferred
 * "thinking…" response, or sends a follow-up after an existing reply.
 * `ephemeral` only applies to a new reply or follow-up; a deferred response keeps
 * the visibility it was deferred with.
 */
export async function respond(interaction, payload, { ephemeral = true } = {}) {
  const flags = ephemeral ? MessageFlags.Ephemeral : undefined;
  if (interaction.replied) return interaction.followUp({ ...payload, flags });
  if (interaction.deferred) return interaction.editReply(payload);
  return interaction.reply({ ...payload, flags });
}
