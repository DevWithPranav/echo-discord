import fs from 'node:fs';
import dotenv from 'dotenv';
import { Events } from 'discord.js';
import client from './bot/botClientOptions.js';
import logger from './logger.js';
import loadHandlers from './bot/loadHandlers.js';
import loadEvents from './handlers/loaders/loadEvents.js';
import loadComponents from './handlers/loaders/loadComponents.js';
import loadCommands from './handlers/loaders/loadCommands.js';
import deployCommands from './handlers/loaders/deployCommands.js';
import loadTasks from './handlers/loaders/loadTasks.js';
import { reloadTranslations } from './bot/i18n.js';
import { clientHealth, startHealthServer } from './bot/health.js';
import { botConfig, PRIVILEGED_INTENTS } from './bot/config.js';
import { connectDatabase, db } from './database/index.js'; // 🗄️ Database (config/database.yml)

dotenv.config({ quiet: true });

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const gracefulShutdown = async (signal) => {
    logger.info(`System >> ${signal} received. Initiating graceful shutdown...`);

    try {
        client.tasks?.stop();
        await client.destroy();
        logger.info('Client destroyed successfully.');
        await db.close();
    } catch (error) {
        logger.error('Error during shutdown:', error);
    } finally {
        process.exit(0);
    }
};

// Posts the database status to `logging.channels.database` once the bot is online (first shard only).
const announceDatabase = async (client) => {
    const channelId = botConfig.logging.channels.database;
    const isFirstShard = (client.shard?.ids?.[0] ?? 0) === 0;
    if (!channelId || !db.connected || !isFirstShard) return;

    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) {
        logger.warn(`Database log channel (${channelId}) is not a text channel the bot can see.`);
        return;
    }
    await channel
        .send(`📦 **Database connected:** ${db.label}`)
        .catch((err) => logger.warn(`Could not post database status: ${err.message}`));
};

const startBot = async () => {
    try {
        console.log('\n\u001b[0m');
        console.log('🧩 System'.cyan, '>>'.blue, 'BOT Starting up...'.green);
        console.log('🧩 System'.cyan, '>>'.blue, `Echo Discord v${version}`.cyan, '(MIT License)'.grey);
        if (botConfig.devMode) console.log('🧩 System'.cyan, '>>'.blue, 'Development mode: the `development` settings in config/bot.yml apply.'.yellow);
        for (const warning of botConfig.warnings) logger.warn(warning);
        console.log(`\u001b[0m`);

        // 🗄️ Connect to the database first (driver chosen in config/database.yml)
        await connectDatabase({ modelsDir: botConfig.paths.models });
        client.db = db;
        client.once(Events.ClientReady, () => announceDatabase(client));

        // 📦 Load bot systems
        await loadHandlers();
        await loadCommands();
        await loadEvents();
        await loadComponents();

        // 🌍 Translations (src/locales) and ⏱️ scheduled tasks (src/tasks), which start once online
        for (const problem of reloadTranslations()) logger.warn(`⚠️ Translations: ${problem}`);
        await loadTasks();
        client.once(Events.ClientReady, () => client.tasks.start(client));

        // 🩺 Health endpoint. Under the sharding manager, src/shard.js serves it for all shards.
        if (!client.shard) startHealthServer(botConfig.health, clientHealth(client, Date.now()), logger);

        // 📝 Register slash commands: first shard only, and only when they changed (commands.autoDeploy)
        if (botConfig.commands.autoDeploy && (client.shard?.ids?.[0] ?? 0) === 0) {
            try {
                await deployCommands();
            } catch (error) {
                // The bot still works with the commands Discord already has.
                logger.error(`Could not register slash commands: ${error.message}`);
            }
        }

        const token = process.env.BOT_TOKEN;
        if (!token) {
            throw new Error('BOT_TOKEN is not defined in environment variables.');
        }

        // 🚀 Login after the database and systems are ready
        await client.login(token);
       // logger.info('🤖 Bot logged in successfully.');

        process.on('SIGINT', () => gracefulShutdown('SIGINT'));
        process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

    } catch (error) {
        if (error?.code === 'DisallowedIntents' || /disallowed intents/i.test(error?.message ?? '')) {
            const privileged = botConfig.client.intents.filter((name) => PRIVILEGED_INTENTS.includes(name));
            logger.error(
                `❌ Discord rejected the privileged intent(s) ${privileged.join(', ') || '(none configured)'}. ` +
                'Enable them in the Developer Portal (your app → Bot → Privileged Gateway Intents), ' +
                'or remove them from config/bot.yml.'
            );
        } else {
            logger.error('❌ Fatal startup error:', error);
        }
        process.exit(1);
    }
};

// 🧪 Global error handling
process.on('unhandledRejection', (reason, promise) => {
    logger.error('❗ Unhandled Rejection at:', promise);
    logger.error('Reason:', reason);
    if (reason instanceof Error) {
        logger.error('Stack Trace:', reason.stack);
    }
});

process.on('uncaughtException', (error) => {
    logger.error('❗ Uncaught Exception:', error);
    logger.error('Stack Trace:', error.stack);
    process.exit(1);
});

process.on('warning', (warning) => {
    logger.warn('⚠️ Node Warning:', warning);
});

startBot();
