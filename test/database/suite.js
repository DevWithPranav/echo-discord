// Shared database test suite. Each *.test.js file runs it for one driver in its own process
// (the database module is a singleton), so drivers never share state.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it, before, after } from "node:test";
import YAML from "yaml";
import { DRIVERS, isPackageInstalled } from "../../src/database/drivers.js";

/**
 * Registers the suite for one driver.
 * @param {string} driver                 d1 | sqlite | mongodb | mysql | postgres
 * @param {() => object} connection       connection settings (as in config/database.yml)
 * @param {{ missing?: string, packages?: string[], setup?: () => void|Promise<void> }} [options]
 *   missing:  reason the database isn't available (e.g. env var not set) — the suite is skipped,
 *             or fails when TEST_REQUIRE_ALL=1 (CI must never skip silently)
 *   packages: npm packages the test needs (defaults to the driver's package)
 *   setup:    runs before connecting (e.g. installing a fetch mock)
 */
export function runDatabaseSuite(driver, connection, { missing, packages, setup } = {}) {
  const label = DRIVERS[driver].label;
  const needed = packages ?? [DRIVERS[driver].package].filter(Boolean);
  const notInstalled = needed.filter((pkg) => !isPackageInstalled(pkg));
  const reason =
    missing ?? (notInstalled.length ? `install ${notInstalled.join(", ")} (npm install --no-save ${notInstalled.join(" ")})` : null);

  if (reason && process.env.TEST_REQUIRE_ALL === "1") {
    describe(`${label} adapter`, () => {
      it("is available", () => assert.fail(`${label} tests can't run: ${reason}`));
    });
    return;
  }

  describe(`${label} adapter`, { skip: reason ?? false }, () => {
    const run = randomBytes(4).toString("hex");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `echo-db-${driver}-`));
    const tables = { items: `test_items_${run}`, migrate: `test_migrate_${run}` };
    let db, Item, MigrateV1, MigrateV2, ValidationError;

    before(async () => {
      process.env.LOG_PATH = path.join(tmp, "logs");
      process.env.LOG_LEVEL ??= "warn";
      await setup?.();

      const configPath = path.join(tmp, "database.yml");
      fs.writeFileSync(configPath, YAML.stringify({ driver, sync: true, connections: { [driver]: connection() } }));
      const modelsDir = path.join(tmp, "models");
      fs.mkdirSync(modelsDir);

      const mod = await import("../../src/database/index.js");
      ({ db, ValidationError } = mod);

      Item = mod.defineModel(
        "TestItem",
        {
          key: { type: "string", required: true, unique: true },
          label: "text",
          score: { type: "number", default: 0 },
          level: { type: "integer", default: 1 },
          active: { type: "boolean", default: true },
          seenAt: "date",
          meta: { type: "json", default: () => ({ tags: [] }) },
        },
        { table: tables.items }
      );
      // V1 creates the table; V2 (same table, more fields) must ALTER it on sync.
      MigrateV1 = mod.defineModel("MigrateV1", { key: "string" }, { table: tables.migrate });
      MigrateV2 = mod.defineModel(
        "MigrateV2",
        { key: "string", extra: { type: "string", unique: true }, flag: "boolean" },
        { table: tables.migrate }
      );

      await mod.connectDatabase({ configPath, modelsDir });
    });

    after(async () => {
      if (db?.connected) {
        try {
          if (driver === "mongodb") {
            for (const name of Object.values(tables)) await db.raw.dropCollection(name).catch(() => {});
          } else if (driver === "d1") {
            for (const name of Object.values(tables)) await db.raw.query(`drop table if exists "${name}"`);
          } else {
            for (const name of Object.values(tables)) await db.raw.schema.dropTableIfExists(name);
          }
        } finally {
          await db.close();
        }
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    });

    const keys = (records) => records.map((r) => r.key);

    it("connects", () => {
      assert.equal(db.connected, true);
      assert.equal(db.driver, driver);
    });

    it("creates records with ids, defaults and timestamps", async () => {
      const a = await Item.create({ key: "a", label: "Alpha", score: 1.5, seenAt: "2025-01-02T03:04:05.678Z" });
      assert.match(a.id, /^[0-9a-f-]{36}$/);
      assert.equal(a.level, 1);
      assert.equal(a.active, true);
      assert.deepEqual(a.meta, { tags: [] });
      assert.ok(a.createdAt instanceof Date);
      await Item.create({ key: "b", label: "Beta", score: 10, level: 5, active: false, meta: { tags: ["x"], n: 2, s: "123" } });
      await Item.create({ key: "c", score: 7, level: 3 });
    });

    it("round-trips every field type", async () => {
      const a = await Item.findOne({ key: "a" });
      assert.equal(a.label, "Alpha");
      assert.equal(a.score, 1.5);
      assert.equal(a.level, 1);
      assert.equal(a.active, true);
      assert.equal(a.seenAt.toISOString(), "2025-01-02T03:04:05.678Z");
      const b = await Item.findOne({ key: "b" });
      assert.equal(b.active, false);
      assert.deepEqual(b.meta, { tags: ["x"], n: 2, s: "123" });
      const c = await Item.findOne({ key: "c" });
      assert.equal(c.label, null);
      assert.equal(c.seenAt, null);
    });

    it("finds by id", async () => {
      const a = await Item.findOne({ key: "a" });
      assert.equal((await Item.findById(a.id)).key, "a");
      assert.equal(await Item.findById("00000000-0000-0000-0000-000000000000"), null);
    });

    it("supports filter operators", async () => {
      assert.deepEqual(keys(await Item.find({ score: { gt: 5 } }, { sort: { score: "asc" } })), ["c", "b"]);
      assert.deepEqual(keys(await Item.find({ level: { gte: 3, lt: 5 } })), ["c"]);
      assert.deepEqual(keys(await Item.find({ key: { in: ["a", "c"] } }, { sort: { key: "asc" } })), ["a", "c"]);
      assert.deepEqual(keys(await Item.find({ key: { notIn: ["a"] } }, { sort: { key: "asc" } })), ["b", "c"]);
      assert.deepEqual(keys(await Item.find({ label: { ne: "Alpha" } }, { sort: { key: "asc" } })), ["b", "c"]);
      assert.deepEqual(keys(await Item.find({ label: null })), ["c"]);
      assert.deepEqual(keys(await Item.find({ label: { ne: null } }, { sort: { key: "asc" } })), ["a", "b"]);
      assert.deepEqual(keys(await Item.find({ active: false })), ["b"]);
      assert.deepEqual(keys(await Item.find({ seenAt: { lt: new Date("2026-01-01") } })), ["a"]);
    });

    it("sorts and paginates", async () => {
      assert.deepEqual(keys(await Item.find({}, { sort: { score: "desc" }, limit: 2 })), ["b", "c"]);
      assert.deepEqual(keys(await Item.find({}, { sort: { score: "desc" }, limit: 2, offset: 1 })), ["c", "a"]);
      assert.deepEqual(keys(await Item.find({}, { sort: { score: "desc" }, offset: 2 })), ["a"]);
    });

    it("counts", async () => {
      assert.equal(await Item.count(), 3);
      assert.equal(await Item.count({ active: true }), 2);
    });

    it("updates and bumps updatedAt", async () => {
      const before = await Item.findOne({ key: "a" });
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(await Item.update({ key: "a" }, { label: "A!", active: false }), 1);
      const updated = await Item.findOne({ key: "a" });
      assert.equal(updated.label, "A!");
      assert.equal(updated.active, false);
      assert.ok(updated.updatedAt > before.updatedAt);
      assert.equal(updated.createdAt.getTime(), before.createdAt.getTime());
      assert.equal(await Item.update({ key: "missing" }, { label: "x" }), 0);
    });

    it("increments numbers, treating null as 0", async () => {
      assert.equal(await Item.increment({ key: "b" }, "level", 3), 1);
      assert.equal((await Item.findOne({ key: "b" })).level, 8);
      await Item.increment({ key: "b" }, "score", -2.5);
      assert.equal((await Item.findOne({ key: "b" })).score, 7.5);
      await Item.update({ key: "c" }, { score: null });
      await Item.increment({ key: "c" }, "score", 4);
      assert.equal((await Item.findOne({ key: "c" })).score, 4);
    });

    it("upserts", async () => {
      assert.equal((await Item.upsert({ key: "a" }, { score: 99 })).score, 99);
      assert.equal(await Item.count(), 3);
      const created = await Item.upsert({ key: "d" }, { score: 1 });
      assert.equal(created.key, "d");
      assert.equal(created.level, 1);
      assert.equal(await Item.count(), 4);
    });

    it("finds or creates", async () => {
      const first = await Item.findOrCreate({ key: "e" }, { label: "E" });
      assert.equal(first.created, true);
      assert.equal(first.record.label, "E");
      const second = await Item.findOrCreate({ key: "e" }, { label: "other" });
      assert.equal(second.created, false);
      assert.equal(second.record.label, "E");
    });

    it("enforces unique fields", async () => {
      await assert.rejects(() => Item.create({ key: "a" }));
    });

    it("rejects invalid input before touching the database", async () => {
      await assert.rejects(() => Item.create({ label: "no key" }), ValidationError);
      await assert.rejects(() => Item.create({ key: "z", nope: 1 }), /Unknown field "nope"/);
      await assert.rejects(() => Item.create({ key: "z", level: 1.5 }), /must be an integer/);
      await assert.rejects(() => Item.find({ score: { like: 1 } }), /Unknown filter operator/);
      await assert.rejects(() => Item.delete(), /needs a filter/);
      await assert.rejects(() => Item.update({ key: "a" }, { key: null }), /is required/);
      await assert.rejects(() => Item.find({ meta: 1 }), /json field/);
      assert.equal(await Item.count(), 5);
    });

    it("deletes and returns the count", async () => {
      assert.equal(await Item.delete({ key: { in: ["d", "e"] } }), 2);
      assert.equal(await Item.count(), 3);
    });

    it("adds missing columns to an existing table", async () => {
      const record = await MigrateV2.create({ key: "m", extra: "hello", flag: true });
      const found = await MigrateV2.findById(record.id);
      assert.equal(found.extra, "hello");
      assert.equal(found.flag, true);
      assert.equal((await MigrateV1.findOne({ key: "m" })).key, "m");
    });

    it("exposes the raw client", async () => {
      let count;
      if (driver === "d1") count = (await db.raw.query(`select count(*) as n from "${tables.items}"`)).rows[0].n;
      else if (driver === "mongodb") count = await db.raw.collection(tables.items).countDocuments();
      else count = (await db.raw(tables.items).count({ n: "*" }))[0].n;
      assert.equal(Number(count), 3);
    });

    it("deletes everything with {}", async () => {
      assert.equal(await Item.delete({}), 3);
      assert.equal(await Item.count(), 0);
    });
  });
}
