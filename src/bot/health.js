// Health endpoint (`health` in config/bot.yml): GET /health → 200 when every shard is connected
// to Discord, 503 otherwise, with details as JSON. Used by the Docker HEALTHCHECK and deploys.
import http from "node:http";
import { Status } from "discord.js";

/** What one bot process reports about itself (also runs inside shards via broadcastEval). */
export const shardStatus = (client) => ({
  ids: client.shard?.ids ?? [0],
  ready: client.isReady(),
  status: client.ws.status,
  ping: client.ws.ping,
  guilds: client.guilds.cache.size,
});

/** Turns shard reports into the health response. */
export function summarize(shards, { expected = shards.length, startedAt = Date.now() } = {}) {
  const ready = shards.filter((shard) => shard.ready && shard.status === Status.Ready);
  const healthy = shards.length > 0 && shards.length >= expected && ready.length === shards.length;
  return {
    healthy,
    status: healthy ? "ok" : shards.length < expected ? "starting" : "degraded",
    uptime: Math.round((Date.now() - startedAt) / 1000),
    shards: shards.map((shard) => ({
      ids: shard.ids,
      status: Status[shard.status] ?? String(shard.status),
      ping: shard.ping >= 0 ? shard.ping : null,
      guilds: shard.guilds,
    })),
  };
}

const withTimeout = (promise, ms, message) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms).unref())]);

/** Health of a single-process bot. */
export const clientHealth = (client, startedAt) => async () => summarize([shardStatus(client)], { startedAt });

/** Health of all shards, asked through the ShardingManager. */
export const managerHealth = (manager, startedAt) => async () => {
  // totalShards is "auto" until the manager has asked Discord how many shards to run.
  if (manager.shards.size === 0) return summarize([], { expected: 1, startedAt });
  const expected = typeof manager.totalShards === "number" ? manager.totalShards : manager.shards.size;
  try {
    const shards = await withTimeout(manager.broadcastEval(shardStatus), 5000, "shards did not answer within 5 s");
    return summarize(shards, { expected, startedAt });
  } catch (err) {
    return { healthy: false, status: "degraded", uptime: Math.round((Date.now() - startedAt) / 1000), error: err.message, shards: [] };
  }
};

/**
 * Starts the HTTP server. A port that's taken is logged, not fatal: the bot keeps running.
 * @returns {http.Server|null}
 */
export function startHealthServer({ enabled, host, port, path }, getHealth, logger = console) {
  if (!enabled) return null;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method !== "GET" || url.pathname !== path) {
      res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "not found" }));
      return;
    }
    let health;
    try {
      health = await getHealth();
    } catch (err) {
      health = { healthy: false, status: "error", error: err.message };
    }
    res.writeHead(health.healthy ? 200 : 503, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(health));
  });
  server.on("error", (err) => {
    logger.warn(`Health check endpoint not available on ${host}:${port}: ${err.message}. Change health.port in config/bot.yml.`);
  });
  server.listen(port, host, () => logger.info?.(`Health check: http://${host}:${port}${path}`));
  server.unref();
  return server;
}
