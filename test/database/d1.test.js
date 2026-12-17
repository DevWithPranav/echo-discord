// Cloudflare D1 through a local mock of its HTTP query API, backed by SQLite.
// The mock enforces what the real API documents: Bearer auth and string-only params.
import { createRequire } from "node:module";
import { runDatabaseSuite } from "./suite.js";

const require = createRequire(import.meta.url);

function installD1Mock() {
  const Database = require("better-sqlite3");
  const sqlite = new Database(":memory:");
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  globalThis.fetch = async (url, init) => {
    if (!String(url).endsWith("/accounts/test-account/d1/database/test-db/query")) {
      return reply(404, { success: false, errors: [{ code: 7003, message: "No route for the URI" }], result: null });
    }
    if (init?.headers?.Authorization !== "Bearer test-token") {
      return reply(401, { success: false, errors: [{ code: 10000, message: "Authentication error" }], result: null });
    }

    const { sql, params = [] } = JSON.parse(init.body);
    const bad = params.find((p) => typeof p !== "string");
    if (bad !== undefined) {
      return reply(400, { success: false, errors: [{ code: 7400, message: `params must be strings, got ${typeof bad}` }], result: null });
    }

    try {
      const statement = sqlite.prepare(sql);
      const results = statement.reader ? statement.all(...params) : [];
      const changes = statement.reader ? 0 : statement.run(...params).changes;
      return reply(200, { success: true, errors: [], messages: [], result: [{ success: true, results, meta: { changes } }] });
    } catch (err) {
      return reply(400, { success: false, errors: [{ code: 7500, message: err.message }], result: null });
    }
  };
}

runDatabaseSuite("d1", () => ({ accountId: "test-account", databaseId: "test-db", apiToken: "test-token" }), {
  packages: ["better-sqlite3"],
  setup: installD1Mock,
});
