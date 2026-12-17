import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { PermissionsBitField } from "discord.js";
import { loadBotConfig } from "../../src/bot/config.js";
import { checkGuards, resetCooldowns, validateGuards } from "../../src/bot/guards.js";

const OWNER = "100000000000000001";
const USER = "100000000000000002";
const defaults = loadBotConfig(path.join(os.tmpdir(), "echo-no-such-config.yml"));
const config = { ...defaults, ownerIds: [OWNER] };

const interaction = ({ user = USER, guild = true, member = [], app = [] } = {}) => ({
  user: { id: user },
  inGuild: () => guild,
  memberPermissions: guild ? new PermissionsBitField(member) : null,
  appPermissions: guild ? new PermissionsBitField(app) : null,
});
const check = (module, i = interaction(), extra = {}) =>
  checkGuards({}, i, module, { key: "command:test", label: "`/test`", config, ...extra });

describe("command and component rules", () => {
  beforeEach(() => resetCooldowns());

  it("lets a file without rules run", async () => {
    assert.equal(await check({}), null);
    assert.equal(await check({}, interaction({ guild: false })), null);
  });

  it("limits ownerOnly to the configured owners", async () => {
    assert.equal(await check({ ownerOnly: true }, interaction({ user: OWNER })), null);
    assert.equal(await check({ ownerOnly: true }), "⛔ `/test` is only for the bot's owners.");
  });

  it("falls back to the application owner when no ownerIds are set", async () => {
    const client = { application: { fetch: async () => ({ owner: { id: OWNER } }) } };
    const run = (user) =>
      checkGuards(client, interaction({ user }), { ownerOnly: true }, { key: "k", label: "`/test`", config: defaults });
    assert.equal(await run(OWNER), null);
    assert.match(await run(USER), /only for the bot's owners/);
  });

  it("blocks guildOnly and permission-needing files in DMs", async () => {
    assert.equal(await check({ guildOnly: true }, interaction({ guild: false })), "🏠 `/test` only works in a server.");
    assert.match(await check({ userPermissions: ["ManageGuild"] }, interaction({ guild: false })), /only works in a server/);
    assert.equal(await check({ guildOnly: true }), null);
  });

  it("checks the user's permissions", async () => {
    const module = { userPermissions: ["ManageGuild", "KickMembers"] };
    assert.equal(
      await check(module, interaction({ member: ["KickMembers"] })),
      "🔒 You need these permissions to use `/test`: `ManageGuild`."
    );
    assert.equal(await check(module, interaction({ member: ["Administrator"] })), null, "Administrator has every permission");
  });

  it("checks the bot's permissions, including the old requiredPermissions name", async () => {
    assert.equal(
      await check({ botPermissions: ["ManageRoles"], requiredPermissions: ["EmbedLinks"] }, interaction({ app: ["EmbedLinks"] })),
      "❗ I'm missing these permissions here: `ManageRoles`."
    );
    assert.equal(await check({ requiredPermissions: ["EmbedLinks"] }, interaction({ app: ["EmbedLinks"] })), null);
  });

  it("applies cooldowns per user and per command", async () => {
    const now = 1_700_000_000_000;
    const module = { cooldown: 10 };
    assert.equal(await check(module, interaction(), { now }), null);
    assert.equal(
      await check(module, interaction(), { now: now + 4000 }),
      `⏳ You can use \`/test\` again <t:${(now + 10_000) / 1000}:R>.`
    );
    assert.equal(await check(module, interaction({ user: OWNER }), { now: now + 4000 }), null, "other users aren't affected");
    assert.equal(await check(module, interaction(), { now: now + 4000, key: "command:other" }), null, "other commands aren't affected");
    assert.equal(await check(module, interaction(), { now: now + 10_000 }), null, "usable again once it expires");
  });

  it("uses commands.defaultCooldown unless the file sets its own", async () => {
    const now = 1_700_000_000_000;
    assert.equal(await check({}, interaction(), { now, defaultCooldown: 5 }), null);
    assert.match(await check({}, interaction(), { now: now + 1000, defaultCooldown: 5 }), /again/);
    assert.equal(await check({ cooldown: 0 }, interaction(), { now: now + 1000, defaultCooldown: 5 }), null, "cooldown: 0 opts out");
  });

  it("does not start a cooldown when another rule blocks the command", async () => {
    const now = 1_700_000_000_000;
    const module = { cooldown: 10, userPermissions: ["ManageGuild"] };
    assert.match(await check(module, interaction(), { now }), /You need/);
    assert.equal(await check(module, interaction({ member: ["ManageGuild"] }), { now: now + 1 }), null);
  });

  it("explains invalid rules in command and component files", () => {
    assert.deepEqual(validateGuards({ cooldown: 3, userPermissions: ["BanMembers"], guildOnly: true, ownerOnly: false }), []);
    assert.deepEqual(validateGuards({ userPermissions: ["Ban"] }), ["unknown permission(s) in userPermissions: Ban"]);
    assert.deepEqual(validateGuards({ botPermissions: "Ban" }), ["botPermissions must be a list of permission names"]);
    assert.deepEqual(validateGuards({ cooldown: "5" }), ["cooldown must be a number of seconds (0 or more)"]);
    assert.deepEqual(validateGuards({ guildOnly: "yes" }), ["guildOnly must be true or false"]);
  });
});
