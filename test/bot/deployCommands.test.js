import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { describe, it, before, after, beforeEach } from "node:test";

// Fake credentials: set before the module loads .env (dotenv never overrides existing values).
process.env.BOT_TOKEN = "test-token";
process.env.DISCORD_ID = "111111111111111111";

const { deployCommands } = await import("../../src/handlers/loaders/deployCommands.js");
const { default: client } = await import("../../src/bot/botClientOptions.js");

const GLOBAL = "/applications/111111111111111111/commands";
const guildRoute = (id) => `/applications/111111111111111111/guilds/${id}/commands`;
const ping = { name: "ping", description: "Replies with Pong!" };
const hello = { name: "hello", description: "Says hello" };

describe("slash command registration", () => {
  let tmp, stateFile, calls, rest;
  const deploy = (options) => deployCommands({ stateFile, rest, ...options });

  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "echo-deploy-"));
  });
  after(async () => {
    fs.rmSync(tmp, { recursive: true, force: true });
    await client.destroy();
  });
  beforeEach(() => {
    stateFile = path.join(tmp, `state-${Math.random().toString(36).slice(2)}.json`);
    calls = [];
    rest = { put: async (route, { body }) => calls.push({ route, body }) };
  });

  it("registers on the first start and remembers it", async () => {
    const result = await deploy({ commands: [ping], target: { scope: "global", guildIds: [] } });
    assert.equal(result, "registered");
    assert.deepEqual(calls, [{ route: GLOBAL, body: [ping] }]);
    assert.ok(fs.existsSync(stateFile));
  });

  it("skips registration when nothing changed", async () => {
    const target = { scope: "global", guildIds: [] };
    await deploy({ commands: [ping], target });
    calls.length = 0;
    assert.equal(await deploy({ commands: [ping], target }), "unchanged");
    assert.equal(calls.length, 0);
  });

  it("registers again when a command changes, or when forced", async () => {
    const target = { scope: "global", guildIds: [] };
    await deploy({ commands: [ping], target });
    calls.length = 0;
    assert.equal(await deploy({ commands: [ping, hello], target }), "registered");
    assert.deepEqual(calls, [{ route: GLOBAL, body: [ping, hello] }]);
    calls.length = 0;
    assert.equal(await deploy({ commands: [ping, hello], target, force: true }), "registered");
    assert.equal(calls.length, 1);
  });

  it("registers per server in guild scope, and again when the scope changes", async () => {
    const guilds = { scope: "guild", guildIds: ["222222222222222222", "333333333333333333"] };
    await deploy({ commands: [ping], target: guilds });
    assert.deepEqual(
      calls.map((c) => c.route),
      [guildRoute("222222222222222222"), guildRoute("333333333333333333")]
    );
    calls.length = 0;
    assert.equal(await deploy({ commands: [ping], target: guilds }), "unchanged");
    assert.equal(await deploy({ commands: [ping], target: { scope: "global", guildIds: [] } }), "registered");
    assert.deepEqual(calls.map((c) => c.route), [GLOBAL]);
  });

  it("can clear old global commands after switching to guild scope", async () => {
    await deploy({ commands: [ping], target: { scope: "guild", guildIds: ["222222222222222222"] }, clearGlobal: true });
    assert.deepEqual(calls, [
      { route: GLOBAL, body: [] },
      { route: guildRoute("222222222222222222"), body: [ping] },
    ]);
  });

  it("fails clearly without credentials", async () => {
    const token = process.env.BOT_TOKEN;
    delete process.env.BOT_TOKEN;
    try {
      await assert.rejects(() => deploy({ commands: [ping] }), /BOT_TOKEN and DISCORD_ID/);
    } finally {
      process.env.BOT_TOKEN = token;
    }
  });
});
