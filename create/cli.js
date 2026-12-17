#!/usr/bin/env node
// Creates a new Echo Discord bot project.
//   npm create echo-discord@latest [directory] [-- --yes --no-install --no-git]
//   npx create-echo-discord@latest [directory]
// No dependencies on purpose: this runs before anything is installed.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE = path.join(HERE, "template");
const { version } = JSON.parse(fs.readFileSync(path.join(HERE, "package.json"), "utf8"));
const MIN_NODE = [20, 19];

// Files npm won't publish under their real names.
const RENAMES = { _gitignore: ".gitignore", "_package-lock.json": "package-lock.json" };

const color = (code) => (text) => (process.stdout.isTTY ? `\x1b[${code}m${text}\x1b[0m` : text);
const bold = color(1);
const cyan = color(36);
const green = color(32);
const red = color(31);
const grey = color(90);

const USAGE = `Usage: npm create echo-discord@latest [directory] -- [options]

Options:
  --yes          Use the defaults, don't ask anything
  --no-install   Don't install dependencies
  --no-git       Don't initialize a git repository
  -h, --help     Show this help`;

/** A valid npm package name from a folder name: "My Bot!" → "my-bot". */
export function toPackageName(folder) {
  const name = path
    .basename(path.resolve(folder))
    .toLowerCase()
    .replace(/[^a-z0-9._~-]+/g, "-")
    .replace(/^[-._]+|-+$/g, "");
  return name || "echo-bot";
}

/** Which package manager started us (npm create / pnpm create / yarn create / bun create). */
function packageManager() {
  const agent = process.env.npm_config_user_agent ?? "";
  for (const name of ["pnpm", "yarn", "bun"]) if (agent.startsWith(name)) return name;
  return "npm";
}

function run(command, args, cwd) {
  const isWindows = process.platform === "win32";
  return spawnSync(command, args, { cwd, stdio: "inherit", shell: isWindows }).status === 0;
}

/** Copies the template into an empty (or new) folder and sets the project's name. */
export function createProject(target, { name = toPackageName(target) } = {}) {
  if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
    throw new Error(`${target} is not empty. Choose a new folder name.`);
  }
  fs.mkdirSync(target, { recursive: true });
  fs.cpSync(TEMPLATE, target, { recursive: true });
  for (const [from, to] of Object.entries(RENAMES)) {
    const source = path.join(target, from);
    if (fs.existsSync(source)) fs.renameSync(source, path.join(target, to));
  }

  const packageFile = path.join(target, "package.json");
  const pkg = JSON.parse(fs.readFileSync(packageFile, "utf8"));
  pkg.name = name;
  fs.writeFileSync(packageFile, `${JSON.stringify(pkg, null, 2)}\n`);

  const lockFile = path.join(target, "package-lock.json");
  if (fs.existsSync(lockFile)) {
    const lock = JSON.parse(fs.readFileSync(lockFile, "utf8"));
    lock.name = name;
    if (lock.packages?.[""]) lock.packages[""].name = name;
    fs.writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`);
  }
  return { name };
}

async function main() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < MIN_NODE[0] || (major === MIN_NODE[0] && minor < MIN_NODE[1])) {
    throw new Error(`Echo Discord needs Node.js ${MIN_NODE.join(".")} or newer; you have ${process.versions.node}.`);
  }

  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      yes: { type: "boolean", short: "y" },
      install: { type: "boolean", default: true },
      git: { type: "boolean", default: true },
      help: { type: "boolean", short: "h" },
    },
    allowNegative: true,
  });
  if (values.help) return console.log(USAGE);

  console.log(`\n${bold(cyan("Echo Discord"))} ${grey(`v${version}`)} — create a Discord bot\n`);

  let folder = positionals[0];
  if (!folder) {
    if (values.yes || !process.stdin.isTTY) folder = "echo-bot";
    else {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      folder = (await rl.question(`Project folder ${grey("(echo-bot)")}: `)).trim() || "echo-bot";
      rl.close();
    }
  }

  const target = path.resolve(folder);
  const { name } = createProject(target);
  console.log(`${green("✔")} Created ${bold(name)} in ${target}`);

  const pm = packageManager();
  if (values.install) {
    console.log(`\nInstalling dependencies with ${pm}...\n`);
    if (!run(pm, ["install"], target)) console.log(red(`\nInstalling failed. Run "${pm} install" in ${folder} yourself.`));
  }

  if (values.git && spawnSync("git", ["--version"], { stdio: "ignore" }).status === 0) {
    const inside = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: target, stdio: "ignore" }).status === 0;
    if (!inside && spawnSync("git", ["init", "-q"], { cwd: target, stdio: "ignore" }).status === 0) {
      console.log(`${green("✔")} Initialized a git repository`);
    }
  }

  const runScript = pm === "npm" ? "npm run" : pm;
  console.log(`
${bold("Next steps:")}
  cd ${path.relative(process.cwd(), target) || "."}${values.install ? "" : `\n  ${pm} install`}
  ${runScript} setup            ${grey("# bot token, database")}
  ${runScript} start:dev        ${grey("# run the bot; restarts when you save")}
  ${runScript} make:command hi  ${grey("# your first command")}

Docs: README.md in your project.
`);
}

// Only run when started as a program (tests import createProject).
// npm starts bins through a symlink (or a .cmd shim), so compare real paths.
const startedDirectly = (() => {
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (startedDirectly) {
  main().catch((err) => {
    console.error(red(`\n✖ ${err.message}`));
    process.exit(1);
  });
}
