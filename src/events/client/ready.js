import { Events, ActivityType } from 'discord.js';
import colors from 'colors';
import { botConfig } from '../../bot/config.js';

export default {
  name: Events.ClientReady,
  once: true,
  execute(client) {
    console.log("🧩System".cyan, ">>".blue, `✅ Bot started on ${client.guilds.cache.size} servers.`.green);
    console.log("Bot".cyan, ">>".blue, `👤 Logged in as ${client.user.tag}`.green);

    // `presence` in config/bot.yml
    const { status, activities, interval, order } = botConfig.presence;
    let next = 0;

    const pickActivity = () => {
      if (activities.length === 0) return null;
      if (order === 'sequential') return activities[next++ % activities.length];
      return activities[Math.floor(Math.random() * activities.length)];
    };

    const updatePresence = () => {
      try {
        const activity = pickActivity();
        client.user.setPresence({
          status,
          activities: activity ? [{ ...activity, type: ActivityType[activity.type] }] : [],
        });
        if (activity) console.log("✅Status".cyan, ">>".blue, `🎮 Updated to "${activity.name}"`.green);
      } catch (err) {
        console.error("❌ Failed to update presence:", err);
      }
    };

    updatePresence(); // Set immediately on ready

    // Only rotate when there is something to rotate to.
    if (activities.length > 1) setInterval(updatePresence, interval * 1000).unref();
  }
};
