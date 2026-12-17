// Runs when TEST_POSTGRES_URL is set, e.g. postgres://postgres:test@127.0.0.1:5432/echo_test
import { runDatabaseSuite } from "./suite.js";

runDatabaseSuite("postgres", () => ({ url: process.env.TEST_POSTGRES_URL }), {
  missing: process.env.TEST_POSTGRES_URL ? undefined : "set TEST_POSTGRES_URL to run",
});
