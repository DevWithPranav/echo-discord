import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { describe, it, mock, before, after } from "node:test";
import { PROJECT_ROOT } from "../../src/database/config.js";
import { TaskScheduler, parseEvery, validateTask } from "../../src/bot/tasks.js";
import { planTask } from "../../src/generators/templates.js";

const quietLogger = () => {
  const lines = { warn: [], error: [], debug: [] };
  return { lines, warn: (m) => lines.warn.push(m), error: (m) => lines.error.push(m), debug: (m) => lines.debug.push(m) };
};
const fakeClient = (shardId) => ({ shard: shardId === undefined ? null : { ids: [shardId] } });

describe("scheduled tasks", () => {
  it("reads durations", () => {
    assert.equal(parseEvery("30s"), 30);
    assert.equal(parseEvery("5m"), 300);
    assert.equal(parseEvery("1h30m"), 5400);
    assert.equal(parseEvery("1d"), 86400);
    assert.equal(parseEvery("90"), 90);
    assert.equal(parseEvery(2.5), 2.5);
    for (const bad of ["", "soon", "1w", "-5", 0, "0s", "1h 30m"]) assert.equal(parseEvery(bad), null, String(bad));
  });

  it("explains invalid task files", () => {
    const execute = () => {};
    assert.deepEqual(validateTask({ every: "1h", execute }), []);
    assert.deepEqual(validateTask({ schedule: "0 9 * * 1-5", timezone: "Europe/Berlin", runOnStart: true, execute }), []);
    assert.deepEqual(validateTask({ every: "1h" }), ['missing "execute(client)"']);
    assert.match(validateTask({ execute })[0], /either "schedule".*or "every"/);
    assert.match(validateTask({ every: "1h", schedule: "* * * * *", execute })[0], /not both/);
    assert.match(validateTask({ schedule: "every day", execute })[0], /not a valid cron expression/);
    assert.match(validateTask({ every: "often", execute })[0], /duration/);
    assert.match(validateTask({ every: "0.5s", execute })[0], /at least 1 second/);
    assert.match(validateTask({ every: "1h", timezone: "Mars/Base", execute })[0], /time zone/);
    assert.match(validateTask({ every: "1h", allShards: "yes", execute })[0], /allShards must be true or false/);
  });

  it("runs interval tasks on time, and runOnStart right away", async () => {
    // One interval at a time, letting each run finish (a run still going would skip the next one).
    const advance = async (ms) => {
      mock.timers.tick(ms);
      await new Promise((resolve) => setImmediate(resolve));
    };
    mock.timers.enable({ apis: ["setInterval"] });
    try {
      const runs = [];
      const scheduler = new TaskScheduler({ logger: quietLogger() });
      scheduler.add("tick", { every: "10s", runOnStart: true, execute: (client) => runs.push(client) });
      const client = fakeClient();
      scheduler.start(client);
      assert.equal(runs.length, 1, "runOnStart");
      await new Promise((resolve) => setImmediate(resolve)); // let the first run finish
      for (let i = 0; i < 3; i++) await advance(10_000);
      assert.equal(runs.length, 4);
      assert.equal(runs[0], client, "execute gets the client");
      scheduler.stop();
      await advance(30_000);
      assert.equal(runs.length, 4, "stopped");
    } finally {
      mock.timers.reset();
    }
  });

  it("schedules cron tasks in their time zone", () => {
    const scheduler = new TaskScheduler({ timezone: "UTC", logger: quietLogger() });
    scheduler.add("berlin", { schedule: "0 9 * * *", timezone: "Europe/Berlin", execute() {} });
    scheduler.add("utc", { schedule: "0 9 * * *", execute() {} });
    scheduler.start(fakeClient());
    try {
      const berlin = scheduler.nextRun("berlin");
      const utc = scheduler.nextRun("utc");
      assert.equal(utc.getUTCHours(), 9);
      assert.equal(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", timeZone: "Europe/Berlin", hour12: false }).format(berlin), "09");
      assert.notEqual(berlin.getUTCHours(), 9, "Berlin is never UTC");
    } finally {
      scheduler.stop();
    }
  });

  it("runs tasks on the first shard only, unless allShards", () => {
    const runs = [];
    const make = () => {
      const scheduler = new TaskScheduler({ logger: quietLogger() });
      scheduler.add("first-only", { every: "1h", runOnStart: true, execute: () => runs.push("first-only") });
      scheduler.add("everywhere", { every: "1h", runOnStart: true, allShards: true, execute: () => runs.push("everywhere") });
      return scheduler;
    };
    const second = make();
    second.start(fakeClient(1));
    second.stop();
    assert.deepEqual(runs, ["everywhere"]);
    const first = make();
    first.start(fakeClient(0));
    first.stop();
    assert.deepEqual(runs.sort(), ["everywhere", "everywhere", "first-only"]);
  });

  it("skips overlapping runs and logs failures without throwing", async () => {
    const logger = quietLogger();
    const scheduler = new TaskScheduler({ logger });
    let release;
    scheduler.add("slow", { every: "1h", execute: () => new Promise((resolve) => (release = resolve)) });
    scheduler.add("broken", { every: "1h", execute: () => { throw new Error("boom"); } });
    assert.equal(scheduler.add("slow", { every: "1h", execute() {} }), false, "names are unique");

    const firstRun = scheduler.run("slow");
    assert.equal(await scheduler.run("slow"), "skipped");
    release();
    assert.equal(await firstRun, "done");
    assert.equal(await scheduler.run("broken"), "failed");
    assert.match(logger.lines.error[0], /Task "broken" failed: Error: boom/);
    await assert.rejects(scheduler.run("nope"), /No task named "nope"/);
  });

  describe("generator", () => {
    let dir;
    before(() => {
      dir = fs.mkdtempSync(path.join(PROJECT_ROOT, "test", ".generated-"));
    });
    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    it("creates tasks the loader accepts", async () => {
      const paths = { tasks: dir };
      for (const [name, options] of [["Daily Report", { cron: "0 9 * * *" }], ["sync", { every: "15m" }], ["hourly", {}]]) {
        const plan = planTask({ name, ...options }, { paths });
        fs.writeFileSync(plan.file, plan.content);
        const task = (await import(pathToFileURL(plan.file).href)).default;
        assert.deepEqual(validateTask(task), [], name);
      }
      assert.ok(fs.existsSync(path.join(dir, "daily-report.js")));
      assert.throws(() => planTask({ name: "x", every: "1h", cron: "* * * * *" }, { paths }), /not both/);
      assert.throws(() => planTask({ name: "x", cron: "nope" }, { paths }), /cron/);
      assert.throws(() => planTask({}, { paths }), /needs a name/);
    });
  });
});
