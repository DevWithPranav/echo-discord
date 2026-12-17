// Scheduled tasks: files in `paths.tasks` (default src/tasks/).
//
//   export default {
//     schedule: "0 9 * * *",        // cron: every day at 09:00 (or `every: "1h"`)
//     timezone: "Europe/Berlin",    // optional; default `tasks.timezone` in config/bot.yml
//     runOnStart: false,            // also run once when the bot comes online
//     allShards: false,             // run on every shard instead of only the first
//     async execute(client) { ... },
//   };
import { Cron } from "croner";

const UNITS = { s: 1, m: 60, h: 3600, d: 86400 };

/** "90", 90, "30s", "5m", "1h30m", "1d" → seconds; null if it isn't a duration. */
export function parseEvery(value) {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  const text = String(value ?? "").trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text) > 0 ? Number(text) : null;
  if (!/^(\d+(\.\d+)?[smhd])+$/.test(text)) return null;
  let seconds = 0;
  for (const [, amount, unit] of text.matchAll(/(\d+(?:\.\d+)?)([smhd])/g)) seconds += Number(amount) * UNITS[unit];
  return seconds > 0 ? seconds : null;
}

const validTimezone = (zone) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** Checks a task file; returns the problems found (empty when it can be scheduled). */
export function validateTask(task) {
  if (!task || typeof task.execute !== "function") return ['missing "execute(client)"'];
  const problems = [];
  if (task.name !== undefined && (typeof task.name !== "string" || !task.name.trim())) problems.push("name must be text");
  if ((task.schedule === undefined) === (task.every === undefined)) {
    problems.push('set either "schedule" (cron, e.g. "0 9 * * *") or "every" (e.g. "1h"), not both');
  } else if (task.schedule !== undefined) {
    try {
      new Cron(String(task.schedule), { paused: true }).stop();
    } catch (err) {
      problems.push(`schedule "${task.schedule}" is not a valid cron expression (${err.message})`);
    }
  } else if (parseEvery(task.every) === null) {
    problems.push(`every must be a duration like 30s, 5m, 1h or 1d (got "${task.every}")`);
  } else if (parseEvery(task.every) < 1) {
    problems.push("every must be at least 1 second");
  }
  if (task.timezone !== undefined && !validTimezone(task.timezone)) problems.push(`timezone "${task.timezone}" is not a valid time zone`);
  for (const field of ["runOnStart", "allShards"]) {
    if (task[field] !== undefined && typeof task[field] !== "boolean") problems.push(`${field} must be true or false`);
  }
  return problems;
}

/** Runs the loaded tasks on their schedules. Available as client.tasks. */
export class TaskScheduler {
  #tasks = new Map(); // name → { task, running, timer }
  #client = null;

  constructor({ timezone = "", logger = console } = {}) {
    this.timezone = timezone;
    this.logger = logger;
  }

  /** Adds a task; returns false if a task with that name already exists. */
  add(name, task) {
    if (this.#tasks.has(name)) return false;
    this.#tasks.set(name, { task, running: false, timer: null });
    return true;
  }

  get names() {
    return [...this.#tasks.keys()];
  }

  /** Starts the schedules. Tasks without allShards only start on the first shard. */
  start(client) {
    this.#client = client;
    const firstShard = (client.shard?.ids?.[0] ?? 0) === 0;
    for (const [name, entry] of this.#tasks) {
      const { task } = entry;
      if (!task.allShards && !firstShard) continue;
      if (task.schedule !== undefined) {
        entry.timer = new Cron(String(task.schedule), { timezone: task.timezone || this.timezone || undefined }, () => this.run(name));
      } else {
        const timer = setInterval(() => this.run(name), parseEvery(task.every) * 1000);
        timer.unref?.();
        entry.timer = { stop: () => clearInterval(timer) };
      }
      if (task.runOnStart) this.run(name);
    }
  }

  /**
   * Runs a task now (also by hand: client.tasks.run("name")). A run is skipped while the
   * previous one is still going. Errors are logged, never thrown.
   * @returns {Promise<"done"|"failed"|"skipped">}
   */
  async run(name) {
    const entry = this.#tasks.get(name);
    if (!entry) throw new Error(`No task named "${name}"`);
    if (entry.running) {
      this.logger.warn(`⏱️ Task "${name}" is still running; skipped this run.`);
      return "skipped";
    }
    entry.running = true;
    const started = Date.now();
    try {
      await entry.task.execute(this.#client);
      this.logger.debug?.(`⏱️ Task "${name}" finished in ${Date.now() - started} ms.`);
      return "done";
    } catch (err) {
      this.logger.error(`⏱️ Task "${name}" failed: ${err?.stack || err}`);
      return "failed";
    } finally {
      entry.running = false;
    }
  }

  /** When a scheduled task runs next (null for interval tasks and tasks not started). */
  nextRun(name) {
    return this.#tasks.get(name)?.timer?.nextRun?.() ?? null;
  }

  stop() {
    for (const entry of this.#tasks.values()) {
      entry.timer?.stop();
      entry.timer = null;
    }
  }
}
