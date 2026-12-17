import assert from "node:assert/strict";
import { describe, it, beforeEach, before, after } from "node:test";
import { ApplicationCommandType, Collection } from "discord.js";
import interactionCreate from "../../src/events/client/interactionCreate.js";
import { ComponentRegistry } from "../../src/bot/registry.js";
import { resetCooldowns } from "../../src/bot/guards.js";

/** A fake interaction: only the parts interactionCreate uses. */
const fake = (kind, fields = {}) => {
  const replies = [];
  return {
    replies,
    user: { id: "100000000000000002" },
    replied: false,
    deferred: false,
    responded: false,
    inGuild: () => true,
    memberPermissions: null,
    appPermissions: null,
    isAutocomplete: () => kind === "autocomplete",
    isChatInputCommand: () => kind === "slash",
    isContextMenuCommand: () => kind === "user" || kind === "message",
    isButton: () => kind === "button",
    isAnySelectMenu: () => kind === "select",
    isModalSubmit: () => kind === "modal",
    reply: async (payload) => replies.push(payload),
    respond: async (choices) => {
      replies.push({ choices });
    },
    ...fields,
  };
};

describe("interaction routing", () => {
  const calls = [];
  const client = { commands: new Collection(), components: new ComponentRegistry() };

  // Keep expected warnings and errors out of the test output.
  const quiet = {};
  before(() => {
    for (const method of ["warn", "error"]) {
      quiet[method] = console[method];
      console[method] = () => {};
    }
  });
  after(() => Object.assign(console, quiet));

  beforeEach(() => {
    calls.length = 0;
    resetCooldowns();
    client.commands.clear();
    client.components.clear();
  });

  it("runs slash commands and context menus that share a name separately", async () => {
    client.commands.set("report", { execute: () => calls.push("slash") });
    client.commands.set("user:report", { execute: () => calls.push("user menu") });
    client.commands.set("message:report", { execute: () => calls.push("message menu") });

    await interactionCreate.execute(fake("slash", { commandType: ApplicationCommandType.ChatInput, commandName: "report" }), client);
    await interactionCreate.execute(fake("user", { commandType: ApplicationCommandType.User, commandName: "report" }), client);
    await interactionCreate.execute(fake("message", { commandType: ApplicationCommandType.Message, commandName: "report" }), client);
    assert.deepEqual(calls, ["slash", "user menu", "message menu"]);
  });

  it("answers autocomplete through the command's autocomplete()", async () => {
    client.commands.set("search", {
      execute() {},
      async autocomplete(_client, interaction) {
        await interaction.respond([{ name: "first", value: "1" }]);
      },
    });
    const interaction = fake("autocomplete", { commandName: "search" });
    await interactionCreate.execute(interaction, client);
    assert.deepEqual(interaction.replies, [{ choices: [{ name: "first", value: "1" }] }]);
  });

  it("answers autocomplete with no choices when there is no handler or it fails", async () => {
    client.commands.set("plain", { execute() {} });
    client.commands.set("broken", {
      execute() {},
      autocomplete() {
        throw new Error("database down");
      },
    });
    for (const commandName of ["plain", "broken", "missing"]) {
      const interaction = fake("autocomplete", { commandName });
      await interactionCreate.execute(interaction, client);
      assert.deepEqual(interaction.replies, [{ choices: [] }], commandName);
    }
  });

  it("passes customId params to components", async () => {
    client.components.add({ customId: "ticket:close:{id}", execute: (interaction, params) => calls.push(params) });
    await interactionCreate.execute(fake("button", { customId: "ticket:close:42" }), client);
    assert.deepEqual(calls, [{ id: "42" }]);
  });

  it("applies rules to commands and components", async () => {
    client.commands.set("ban", { userPermissions: ["BanMembers"], execute: () => calls.push("ban") });
    client.components.add({ customId: "vote", cooldown: 30, execute: () => calls.push("vote") });

    const ban = fake("slash", { commandType: ApplicationCommandType.ChatInput, commandName: "ban" });
    await interactionCreate.execute(ban, client);
    assert.match(ban.replies[0].content, /You need these permissions to use `\/ban`: `BanMembers`/);

    await interactionCreate.execute(fake("button", { customId: "vote" }), client);
    const second = fake("button", { customId: "vote" });
    await interactionCreate.execute(second, client);
    assert.match(second.replies[0].content, /You can use this button again <t:\d+:R>/);
    assert.deepEqual(calls, ["vote"]);
  });

  it("tells the user when nothing handles the interaction", async () => {
    const button = fake("select", { customId: "gone" });
    await interactionCreate.execute(button, client);
    assert.equal(button.replies[0].content, "🔍 select menu `gone` not found.");
  });
});
