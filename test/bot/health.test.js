import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { describe, it, after } from "node:test";
import { Status } from "discord.js";
import { PROJECT_ROOT } from "../../src/database/config.js";
import { clientHealth, managerHealth, startHealthServer, summarize } from "../../src/bot/health.js";

const shard = (id, status = Status.Ready, ready = status === Status.Ready) => ({ ids: [id], ready, status, ping: 42, guilds: 3 });
const fakeClient = (status) => ({ shard: null, isReady: () => status === Status.Ready, ws: { status, ping: 40 }, guilds: { cache: { size: 2 } } });
const silent = { info() {}, warn() {} };

/** Runs a command and resolves with its exit code and output (async, so in-process servers keep answering). */
const run = (args, env) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, args, { env: { ...process.env, ...env } });
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.on("close", (status) => resolve({ status, stdout }));
  });

describe("health check", () => {
  const servers = [];
  after(() => servers.forEach((server) => server.close()));

  const serve = async (getHealth, settings = {}) => {
    const server = startHealthServer({ enabled: true, host: "127.0.0.1", port: 0, path: "/health", ...settings }, getHealth, silent);
    servers.push(server);
    await once(server, "listening");
    return `http://127.0.0.1:${server.address().port}`;
  };

  it("is healthy only when every expected shard is ready", () => {
    assert.equal(summarize([shard(0), shard(1)]).healthy, true);
    assert.equal(summarize([shard(0), shard(1)]).status, "ok");
    const reconnecting = summarize([shard(0), shard(1, Status.Reconnecting)]);
    assert.equal(reconnecting.healthy, false);
    assert.equal(reconnecting.status, "degraded");
    assert.equal(reconnecting.shards[1].status, "Reconnecting");
    assert.equal(summarize([shard(0)], { expected: 2 }).status, "starting");
    assert.equal(summarize([]).healthy, false);
  });

  it("reports a single-process bot", async () => {
    assert.equal((await clientHealth(fakeClient(Status.Ready), Date.now())()).healthy, true);
    const connecting = await clientHealth(fakeClient(Status.Connecting), Date.now())();
    assert.equal(connecting.healthy, false);
    assert.deepEqual(connecting.shards, [{ ids: [0], status: "Connecting", ping: 40, guilds: 2 }]);
  });

  it("asks every shard through the sharding manager", async () => {
    const manager = (shards, totalShards, broadcastEval) => ({ shards: { size: shards }, totalShards, broadcastEval });
    assert.equal((await managerHealth(manager(0, "auto"), Date.now())()).status, "starting");
    assert.equal((await managerHealth(manager(2, 2, async () => [shard(0), shard(1)]), Date.now())()).healthy, true);
    assert.equal((await managerHealth(manager(1, 2, async () => [shard(0)]), Date.now())()).status, "starting");
    const dead = await managerHealth(manager(2, 2, async () => { throw new Error("Shard 1's process exited"); }), Date.now())();
    assert.equal(dead.healthy, false);
    assert.match(dead.error, /exited/);
  });

  it("answers 200 or 503 with details, and 404 elsewhere", async () => {
    let status = Status.Ready;
    const base = await serve(async () => summarize([shard(0, status)]));
    let response = await fetch(`${base}/health`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, "ok");

    status = Status.Disconnected;
    response = await fetch(`${base}/health`);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).shards[0].status, "Disconnected");

    assert.equal((await fetch(`${base}/other`)).status, 404);
    assert.equal((await fetch(`${base}/health`, { method: "POST" })).status, 404);

    const failing = await serve(async () => { throw new Error("broken"); });
    assert.equal((await fetch(`${failing}/health`)).status, 503);
  });

  it("keeps the bot running when the port is taken", async () => {
    const base = await serve(async () => summarize([shard(0)]));
    const warnings = [];
    const clash = startHealthServer({ enabled: true, host: "127.0.0.1", port: Number(new URL(base).port), path: "/health" }, async () => ({}), {
      info() {},
      warn: (message) => warnings.push(message),
    });
    await once(clash, "error");
    assert.match(warnings[0], /not available.*health\.port/);
    assert.equal(startHealthServer({ enabled: false }, async () => ({})), null);
  });

  it("npm run health exits 0 when healthy and 1 when not", async () => {
    let healthy = true;
    const base = await serve(async () => (healthy ? summarize([shard(0)]) : summarize([])), { path: "/status" });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "echo-health-"));
    try {
      const config = path.join(dir, "bot.yml");
      fs.writeFileSync(config, `health:\n  port: ${new URL(base).port}\n  path: /status\n`);
      const check = () => run([path.join(PROJECT_ROOT, "src", "healthcheck.js")], { BOT_CONFIG: config });

      const ok = await check();
      assert.equal(ok.status, 0, ok.stdout);
      assert.match(ok.stdout, /^200 /);
      healthy = false;
      assert.equal((await check()).status, 1);

      fs.writeFileSync(config, "health:\n  port: 1\n");
      const down = await check();
      assert.equal(down.status, 1);
      assert.match(down.stdout, /no answer/);

      fs.writeFileSync(config, "health:\n  enabled: false\n");
      assert.equal((await check()).status, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
