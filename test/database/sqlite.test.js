import { runDatabaseSuite } from "./suite.js";

runDatabaseSuite("sqlite", () => ({ file: ":memory:" }));
