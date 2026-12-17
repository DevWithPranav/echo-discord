// Builds the npm package `create-echo-discord` into dist/create-echo-discord/:
//   cli.js         the installer (npm create echo-discord@latest)
//   template/      a fresh Echo Discord project, copied into the user's new folder
// Usage: node create/build.js [outDir]   (CI publishes the result with npm publish)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PACKAGE_NAME = "create-echo-discord";

/** What a new project gets, from the framework repository. Tests, CI and repo tooling stay behind. */
const TEMPLATE_FILES = ["src", "config", "Dockerfile", "docker-compose.yml", ".dockerignore", ".env.example", "README.md", "LICENSE"];

// Generated or local-only files that must never be copied into the template.
const NEVER = /(^|[\\/])(node_modules|logs|data|\.env|\.generated-[^\\/]*)([\\/]|$)/;

/** The new project's package.json: the framework's scripts and dependencies, under the user's name. */
function projectPackage(framework) {
  const { test, ...scripts } = framework.scripts; // the framework's own test suite isn't shipped
  return {
    name: "echo-bot", // replaced with the folder name by cli.js
    version: "0.1.0",
    private: true,
    description: "A Discord bot built with Echo Discord",
    type: framework.type,
    main: framework.main,
    scripts,
    dependencies: framework.dependencies,
    engines: framework.engines,
    echoDiscord: { version: framework.version },
  };
}

/** The new project's .gitignore: the framework's, minus the lines about its own repository. */
function projectGitignore(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => !/^(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(line.trim()))
    .filter((line) => !/test\/\.generated|generator tests crash|Dependency audit logs/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

export function buildCreatePackage(outDir = path.join(ROOT, "dist", PACKAGE_NAME)) {
  const framework = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  fs.rmSync(outDir, { recursive: true, force: true });
  const template = path.join(outDir, "template");
  fs.mkdirSync(template, { recursive: true });

  for (const entry of TEMPLATE_FILES) {
    fs.cpSync(path.join(ROOT, entry), path.join(template, entry), {
      recursive: true,
      filter: (source) => !NEVER.test(path.relative(ROOT, source)),
    });
  }
  // npm never publishes files named .gitignore or package-lock.json, so ship them renamed.
  fs.writeFileSync(path.join(template, "_gitignore"), projectGitignore(fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8")));
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
  const project = projectPackage(framework);
  lock.version = project.version;
  if (lock.packages?.[""]) {
    const { devDependencies, peerDependencies, license, ...root } = lock.packages[""];
    lock.packages[""] = { ...root, version: project.version, dependencies: project.dependencies };
  }
  fs.writeFileSync(path.join(template, "_package-lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
  fs.writeFileSync(path.join(template, "package.json"), `${JSON.stringify(project, null, 2)}\n`);

  fs.copyFileSync(path.join(ROOT, "create", "cli.js"), path.join(outDir, "cli.js"));
  fs.copyFileSync(path.join(ROOT, "create", "README.md"), path.join(outDir, "README.md"));
  fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(outDir, "LICENSE"));
  fs.writeFileSync(
    path.join(outDir, "package.json"),
    `${JSON.stringify(
      {
        name: PACKAGE_NAME,
        version: framework.version,
        description: "Create a Discord bot with Echo Discord: npm create echo-discord@latest",
        type: "module",
        bin: { [PACKAGE_NAME]: "cli.js" },
        files: ["cli.js", "template"],
        engines: framework.engines,
        keywords: ["discord", "discord.js", "bot", "framework", "create", "template"],
        author: framework.author,
        license: framework.license,
        repository: { type: "git", url: "git+https://github.com/DevWithPranav/echo-discord.git" },
        homepage: "https://github.com/DevWithPranav/echo-discord#readme",
        bugs: { url: "https://github.com/DevWithPranav/echo-discord/issues" },
      },
      null,
      2
    )}\n`
  );
  return outDir;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = buildCreatePackage(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
  console.log(`Built ${PACKAGE_NAME} into ${path.relative(process.cwd(), out) || out}`);
}
