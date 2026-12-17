import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it, before, after } from "node:test";
import { buildCreatePackage } from "../../create/build.js";
import { PROJECT_ROOT } from "../../src/database/config.js";

const isWindows = process.platform === "win32";
const npm = (args, cwd) => spawnSync("npm", args, { cwd, encoding: "utf8", shell: isWindows });

describe("create-echo-discord (npm create echo-discord)", () => {
  let tmp;
  let dist;
  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "echo-create-"));
    dist = buildCreatePackage(path.join(tmp, "dist"));
  });
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("builds a package with the installer and the template, without repo-only files", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(dist, "package.json"), "utf8"));
    const framework = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8"));
    assert.equal(pkg.name, "create-echo-discord");
    assert.equal(pkg.version, framework.version);
    assert.deepEqual(pkg.bin, { "create-echo-discord": "cli.js" });

    const template = path.join(dist, "template");
    for (const file of ["src/bot.js", "config/bot.yml", "Dockerfile", ".env.example", "_gitignore", "_package-lock.json", "package.json"]) {
      assert.ok(fs.existsSync(path.join(template, file)), file);
    }
    for (const file of ["test", ".github", ".env", "node_modules", "logs", "data", "create", "deploy"]) {
      assert.ok(!fs.existsSync(path.join(template, file)), `${file} must not be in the template`);
    }

    const project = JSON.parse(fs.readFileSync(path.join(template, "package.json"), "utf8"));
    assert.equal(project.private, true);
    assert.equal(project.echoDiscord.version, framework.version);
    assert.equal(project.scripts.test, undefined, "the framework's own tests aren't shipped");
    assert.equal(project.scripts["start:dev"], framework.scripts["start:dev"]);
    assert.deepEqual(project.dependencies, framework.dependencies);
    assert.doesNotMatch(fs.readFileSync(path.join(template, "_gitignore"), "utf8"), /package-lock\.json|generated/);
  });

  it("publishes every file it needs (npm pack)", () => {
    const result = npm(["pack", "--dry-run", "--json"], dist);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    // npm 10/11 print a list, npm 12 an object keyed by package name.
    const packed = Array.isArray(report) ? report[0] : Object.values(report)[0];
    const files = packed.files.map((file) => file.path.replace(/\\/g, "/"));
    for (const file of ["cli.js", "package.json", "README.md", "LICENSE", "template/_gitignore", "template/_package-lock.json", "template/.env.example", "template/.dockerignore", "template/package.json", "template/src/bot.js"]) {
      assert.ok(files.includes(file), `${file} is published`);
    }
    assert.ok(!files.some((file) => /(^|\/)\.env$/.test(file)), "no .env is published");
  });

  it("creates a working project folder", () => {
    const target = path.join(tmp, "My Cool Bot");
    const result = spawnSync(process.execPath, [path.join(dist, "cli.js"), target, "--no-install", "--no-git"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Created my-cool-bot/);
    assert.match(result.stdout, /npm install/, "says to install when --no-install");

    assert.ok(fs.existsSync(path.join(target, ".gitignore")));
    assert.ok(fs.existsSync(path.join(target, "package-lock.json")));
    assert.ok(!fs.existsSync(path.join(target, "_gitignore")));
    assert.equal(JSON.parse(fs.readFileSync(path.join(target, "package.json"), "utf8")).name, "my-cool-bot");
    const lock = JSON.parse(fs.readFileSync(path.join(target, "package-lock.json"), "utf8"));
    assert.equal(lock.name, "my-cool-bot");
    assert.equal(lock.packages[""].name, "my-cool-bot");

    for (const file of ["src/shard.js", "src/dev.js", "src/generators/make.js"]) {
      assert.equal(spawnSync(process.execPath, ["--check", path.join(target, file)]).status, 0, file);
    }

    const again = spawnSync(process.execPath, [path.join(dist, "cli.js"), target, "--no-install", "--no-git"], { encoding: "utf8" });
    assert.equal(again.status, 1);
    assert.match(again.stderr, /is not empty/);
  });

  it("names projects safely", async () => {
    const { toPackageName } = await import(new URL(`file://${path.join(dist, "cli.js").replace(/\\/g, "/").replace(/^([A-Za-z]):/, "/$1:")}`).href);
    assert.equal(toPackageName("My Cool Bot"), "my-cool-bot");
    assert.equal(toPackageName("./bots/Ticket_Bot"), "ticket_bot");
    assert.equal(toPackageName("!!!"), "echo-bot");
  });
});
