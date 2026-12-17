// Runs when TEST_MYSQL_URL is set, e.g. mysql://root:test@127.0.0.1:3306/echo_test
import { runDatabaseSuite } from "./suite.js";

runDatabaseSuite("mysql", () => ({ url: process.env.TEST_MYSQL_URL }), {
  missing: process.env.TEST_MYSQL_URL ? undefined : "set TEST_MYSQL_URL to run",
});
