import fs from 'node:fs';
import dotenv from 'dotenv';
import { Events } from 'discord.js';
import client from './bot/botClientOptions.js';
import logger from './logger.js';
import loadHandlers from './bot/loadHandlers.js';
import loadEvents from './handlers/loaders/loadEvents.js';
import loadComponents from './handlers/loaders/loadComponents.js';
import { connectDatabase, db } from './database/index.js'; // 🗄️ Database (config/database.yml)

dotenv.config({ quiet: true });

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const gracefulShutdown = async (signal) => {
    logger.info(`System >> ${signal} received. Initiating graceful shutdown...`);

    try {
        await client.destroy();
        logger.info('Client destroyed successfully.');
        await db.close();
    } catch (error) {
        logger.error('Error during shutdown:', error);
    } finally {
        process.exit(0);
    }
};

// Posts the database status to DB_LOG_CHANNEL_ID once the bot is online (first shard only).
const announceDatabase = async (client) => {
    const channelId = process.env.DB_LOG_CHANNEL_ID;
    const isFirstShard = (client.shard?.ids?.[0] ?? 0) === 0;
    if (!channelId || !db.connected || !isFirstShard) return;

    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) {
        logger.warn(`DB_LOG_CHANNEL_ID (${channelId}) is not a text channel the bot can see.`);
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
        console.log(`\u001b[0m`);

        // 🗄️ Connect to the database first (driver chosen in config/database.yml)
        await connectDatabase();
        client.db = db;
        client.once(Events.ClientReady, () => announceDatabase(client));

        // 📦 Load bot systems
        await Promise.all([
           await loadHandlers(),
           await loadEvents(),
           await loadComponents(),
        ]);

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
        logger.error('❌ Fatal startup error:', error);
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
