import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { describe, it, before, after } from "node:test";
import { ApplicationCommandType, Events } from "discord.js";
import { PROJECT_ROOT } from "../../src/database/config.js";
import { planCommand, planContextMenu, planComponent, planEvent, planModel, toFileName, findEvent } from "../../src/generators/templates.js";
import { validateCommand } from "../../src/handlers/loaders/loadCommands.js";
import { validateComponent } from "../../src/handlers/loaders/loadComponents.js";
import { ComponentRegistry } from "../../src/bot/registry.js";

// Inside the project, so generated files can import "discord.js" like real ones.
let root;
let paths;
const emit = async (plan) => {
  fs.mkdirSync(path.dirname(plan.file), { recursive: true });
  fs.writeFileSync(plan.file, plan.content);
  return (await import(pathToFileURL(plan.file).href)).default;
};

describe("generators (npm run make:*)", () => {
  before(() => {
    root = fs.mkdtempSync(path.join(PROJECT_ROOT, "test", ".generated-"));
    paths = Object.fromEntries(["commands", "events", "components", "models"].map((name) => [name, path.join(root, name)]));
  });
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  it("turns names into file names", () => {
    assert.equal(toFileName("Report User!"), "report-user");
    assert.equal(toFileName("ticket:close:{id}"), "ticket-close");
    assert.equal(toFileName("guildMemberAdd"), "guild-member-add");
    assert.equal(toFileName("{id}"), "handler");
  });

  it("creates a slash command the loader accepts", async () => {
    const plan = planCommand({ name: "Hello", description: 'Says "hi"', category: "Fun Stuff" }, { paths });
    assert.equal(plan.file, path.join(paths.commands, "fun-stuff", "hello.js"));
    const command = await emit(plan);
    assert.deepEqual(validateCommand(command), []);
    assert.equal(command.data.toJSON().name, "hello");
    assert.equal(command.data.toJSON().description, 'Says "hi"');

    assert.throws(() => planCommand({ name: "two words" }, { paths }), /slash command name/);
    assert.throws(() => planCommand({ name: "x".repeat(33) }, { paths }), /slash command name/);
    assert.throws(() => planCommand({ name: "ok", description: "d".repeat(101) }, { paths }), /100 characters/);
  });

  it("creates user and message context menus", async () => {
    const user = await emit(planContextMenu({ name: "Report user", type: "user" }, { paths }));
    assert.deepEqual(validateCommand(user), []);
    assert.equal(user.data.toJSON().type, ApplicationCommandType.User);

    const message = await emit(planContextMenu({ name: "Quote", type: "Message" }, { paths }));
    assert.equal(message.data.toJSON().type, ApplicationCommandType.Message);

    assert.throws(() => planContextMenu({ name: "x", type: "channel" }, { paths }), /"user" or "message"/);
    assert.throws(() => planContextMenu({ name: "" }, { paths }), /1–32/);
  });

  it("creates components whose customId templates pass values", async () => {
    for (const kind of ["button", "select", "modal"]) {
      const plan = planComponent({ customId: `${kind}:open:{ticketId}`, kind }, { paths });
      const component = await emit(plan);
      assert.deepEqual(validateComponent(component), [], kind);
      assert.match(plan.content, /async execute\(interaction, \{ ticketId \}, client\)/);
      assert.match(plan.content, new RegExp(`setCustomId\\(\`${kind}:open:\\$\\{ticketId\\}\`\\)`));

      const registry = new ComponentRegistry();
      registry.add(component);
      assert.deepEqual(registry.match(`${kind}:open:7`).params, { ticketId: "7" });
    }
    assert.match(planComponent({ customId: "confirm" }, { paths }).content, /execute\(interaction, params, client\)/);
    assert.equal(planComponent({ customId: "confirm" }, { paths }).file, path.join(paths.components, "buttons", "confirm.js"));

    assert.throws(() => planComponent({ customId: "" }, { paths }), /needs a customId/);
    assert.throws(() => planComponent({ customId: "x".repeat(101) }, { paths }), /100 characters/);
    assert.throws(() => planComponent({ customId: "a:{id}:{id}" }, { paths }), /twice/);
    assert.throws(() => planComponent({ customId: "a", kind: "dropdown" }, { paths }), /--kind/);
  });

  it("creates events by key or name, with intent hints", async () => {
    assert.equal(findEvent("guildMemberAdd"), "GuildMemberAdd");
    assert.equal(findEvent("GUILDCREATE"), "GuildCreate");

    const plan = planEvent({ event: "guildMemberAdd", once: true }, { paths, intents: ["Guilds"] });
    assert.equal(plan.file, path.join(paths.events, "guild", "guild-member-add.js"));
    assert.match(plan.content, /async execute\(member, client\)/);
    assert.ok(plan.notes.some((note) => note.includes("GuildMembers intent")));
    const event = await emit(plan);
    assert.equal(event.name, Events.GuildMemberAdd);
    assert.equal(event.once, true);
    assert.equal(typeof event.execute, "function");

    const covered = planEvent({ event: "MessageCreate" }, { paths, intents: ["Guilds", "GuildMessages", "MessageContent"] });
    assert.ok(!covered.notes.some((note) => note.includes("intent")), "no hint when the intents are configured");
    assert.match(planEvent({ event: "AutoModerationActionExecution" }, { paths }).content, /execute\(\.\.\.args, client\)/);
    assert.throws(() => planEvent({ event: "memberJoin" }, { paths }), /not a discord.js event/);
  });

  it("creates models that import the database from any models folder", () => {
    const plan = planModel({ name: "ticket", table: "support_tickets" }, { paths });
    assert.equal(plan.file, path.join(paths.models, "Ticket.js"));
    assert.match(plan.content, /defineModel\("Ticket", \{/);
    assert.match(plan.content, /\{ table: "support_tickets" \}/);
    const index = plan.content.match(/from "(.+?)";/)[1];
    assert.equal(path.resolve(paths.models, index), path.join(PROJECT_ROOT, "src", "database", "index.js"));
    fs.mkdirSync(paths.models, { recursive: true });
    fs.writeFileSync(plan.file, plan.content);
    assert.equal(spawnSync(process.execPath, ["--check", plan.file]).status, 0, "valid JavaScript");

    const shipped = planModel({ name: "Order" }, { paths: { models: path.join(PROJECT_ROOT, "src", "database", "models") } });
    assert.match(shipped.content, /from "\.\.\/index\.js"/);

    assert.throws(() => planModel({ name: "1Bad" }, { paths }), /model name/);
    assert.throws(() => planModel({ name: "Ok", table: "bad-name" }, { paths }), /table name/);
  });

  it("refuses to overwrite files from the command line unless forced", () => {
    const config = path.join(root, "bot.yml");
    fs.writeFileSync(config, `paths:\n  commands: ${JSON.stringify(paths.commands)}\n`);
    const make = (...args) =>
      spawnSync(process.execPath, [path.join(PROJECT_ROOT, "src", "generators", "make.js"), ...args], {
        env: { ...process.env, BOT_CONFIG: config },
        encoding: "utf8",
      });

    const first = make("command", "greet");
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /Created .*greet\.js/);
    assert.ok(fs.existsSync(path.join(paths.commands, "general", "greet.js")));

    const again = make("command", "greet");
    assert.equal(again.status, 1);
    assert.match(again.stderr, /already exists/);
    assert.equal(make("command", "greet", "--force").status, 0);

    const bad = make("widget", "x");
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /Usage/);
  });
});
