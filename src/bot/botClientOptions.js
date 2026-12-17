import { Client, GatewayIntentBits, Options, Partials } from "discord.js";
import { botConfig } from "./config.js";

const { intents, partials, allowedMentions, cacheLimits } = botConfig.client;

// Everything here comes from `client` in config/bot.yml.
// No `shards` option on purpose: under the ShardingManager (src/shard.js) each process
// receives its own shard IDs from the manager; setting it here would override them.
const client = new Client({
  intents: intents.map((name) => GatewayIntentBits[name]),
  partials: partials.map((name) => Partials[name]),
  allowedMentions: { parse: [...allowedMentions.parse], repliedUser: allowedMentions.repliedUser },
  makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, ...cacheLimits }),
});

export default client;
