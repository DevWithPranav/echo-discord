// Asks the running bot's health endpoint whether it is connected to Discord.
// Exit code 0 = healthy, 1 = not. Used by the Docker HEALTHCHECK; also: npm run health
import { botConfig } from "./bot/config.js";

const { enabled, host, port, path } = botConfig.health;

if (!enabled) {
  console.log("Health endpoint is disabled (health.enabled in config/bot.yml); reporting healthy.");
  process.exit(0);
}

// A server listening on every interface is reachable on 127.0.0.1.
const target = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
const url = `http://${target.includes(":") ? `[${target}]` : target}:${port}${path}`;

try {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  const body = await response.text();
  console.log(`${response.status} ${body}`);
  process.exit(response.ok ? 0 : 1);
} catch (err) {
  console.log(`Unhealthy: no answer from ${url} (${err.cause?.code ?? err.message})`);
  process.exit(1);
}
