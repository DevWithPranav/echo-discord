// Runs when TEST_MONGO_URI is set, e.g. mongodb://127.0.0.1:27017
import { runDatabaseSuite } from "./suite.js";

runDatabaseSuite("mongodb", () => ({ uri: process.env.TEST_MONGO_URI, database: "echo_test" }), {
  missing: process.env.TEST_MONGO_URI ? undefined : "set TEST_MONGO_URI to run",
});
