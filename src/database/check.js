// Tests the database connection from config/database.yml without starting the bot.
// Usage: npm run db:check
import dotenv from "dotenv";
import "colors";
import { connectDatabase, db } from "./index.js";

dotenv.config({ quiet: true });

try {
  await connectDatabase({ sync: false });
  if (db.connected) console.log("Database".cyan, ">>".blue, `Connection to ${db.label} works.`.green);
  await db.close();
  process.exit(0);
} catch (err) {
  console.error("Database".cyan, ">>".blue, `❌ ${err.message}`.red);
  process.exit(1);
}
