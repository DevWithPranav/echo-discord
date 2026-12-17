import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { describe, it, before, after, beforeEach } from "node:test";
import { ApplicationCommandOptionType, ApplicationCommandType, Collection, PermissionsBitField } from "discord.js";
import { PROJECT_ROOT } from "../../src/database/config.js";
import { planSubcommand } from "../../src/generators/templates.js";
import { buildCommandFromFolder } from "../../src/handlers/loaders/loadCommands.js";
import interactionCreate from "../../src/events/client/interactionCreate.js";
import { ComponentRegistry } from "../../src/bot/registry.js";
import { resetCooldowns } from "../../src/bot/guards.js";

let root;
let paths;
const write = (file, content) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};
const writePlan = (plan) => plan.files.forEach(({ file, content, optional }) => (optional && fs.existsSync(file)) || write(file, content));

/** A fake slash command interaction for /<name> [group] <sub>. */
const fakeSlash = (commandName, sub, group = null, fields = {}) => {
  const replies = [];
  return {
    replies,
    commandType: ApplicationCommandType.ChatInput,
    commandName,
    options: { getSubcommand: () => sub, getSubcommandGroup: () => group },
    user: { id: "100000000000000002" },
    replied: false,
    deferred: false,
    inGuild: () => true,
    memberPermissions: new PermissionsBitField([]),
    appPermissions: new PermissionsBitField([]),
    isAutocomplete: () => false,
    isChatInputCommand: () => true,
    isContextMenuCommand: () => false,
    reply: async (payload) => replies.push(payload),
    ...fields,
  };
};

describe("subcommand folders", () => {
  before(() => {
    root = fs.mkdtempSync(path.join(PROJECT_ROOT, "test", ".generated-"));
    paths = { commands: path.join(root, "commands") };
  });
  after(() => fs.rmSync(root, { recursive: true, force: true }));
  beforeEach(() => resetCooldowns());

  it("generates a command folder with subcommands and groups", () => {
    const open = planSubcommand({ command: "Ticket", name: "open", description: "Open a ticket" }, { paths });
    assert.deepEqual(
      open.files.map(({ file, optional }) => [path.relative(paths.commands, file), Boolean(optional)]),
      [[path.join("general", "ticket", "_command.js"), true], [path.join("general", "ticket", "open.js"), false]]
    );
    writePlan(open);
    writePlan(planSubcommand({ command: "ticket", name: "close" }, { paths }));
    writePlan(planSubcommand({ command: "ticket", group: "admin", name: "reset" }, { paths }));
    assert.ok(fs.existsSync(path.join(paths.commands, "general", "ticket", "admin", "_group.js")));

    assert.throws(() => planSubcommand({ command: "ticket", name: "Two Words" }, { paths }), /subcommand name/);
    assert.throws(() => planSubcommand({ command: "ticket", name: "x", group: "a b" }, { paths }), /group name/);
  });

  it("builds one slash command from the folder", async () => {
    const { command, problems } = await buildCommandFromFolder(path.join(paths.commands, "general", "ticket"));
    assert.deepEqual(problems, []);
    assert.deepEqual([...command.subcommands.keys()], ["close", "open", "admin reset"]);

    const json = command.data.toJSON();
    assert.equal(json.name, "ticket");
    assert.deepEqual(
      json.options.map((option) => [option.type, option.name]),
      [[ApplicationCommandOptionType.Subcommand, "close"], [ApplicationCommandOptionType.Subcommand, "open"], [ApplicationCommandOptionType.SubcommandGroup, "admin"]]
    );
    assert.equal(json.options[1].description, "Open a ticket");
    assert.deepEqual(json.options[2].options.map((option) => option.name), ["reset"]);

    const again = await buildCommandFromFolder(path.join(paths.commands, "general", "ticket"));
    assert.equal(again.command.data.toJSON().options.length, 3, "loading twice doesn't duplicate subcommands");
  });

  it("skips broken files with a reason and keeps the rest", async () => {
    const dir = path.join(paths.commands, "general", "mixed");
    write(path.join(dir, "_command.js"), 'import { SlashCommandBuilder } from "discord.js";\nexport default { data: new SlashCommandBuilder().setName("mixed").setDescription("x") };\n');
    write(path.join(dir, "good.js"), 'import { SlashCommandSubcommandBuilder } from "discord.js";\nexport default { data: new SlashCommandSubcommandBuilder().setName("good").setDescription("x"), execute() {} };\n');
    write(path.join(dir, "wrong-builder.js"), 'import { SlashCommandBuilder } from "discord.js";\nexport default { data: new SlashCommandBuilder().setName("wrong").setDescription("x"), execute() {} };\n');
    write(path.join(dir, "bad-rule.js"), 'import { SlashCommandSubcommandBuilder } from "discord.js";\nexport default { data: new SlashCommandSubcommandBuilder().setName("bad").setDescription("x"), cooldown: "5", execute() {} };\n');
    write(path.join(dir, "loose", "thing.js"), "export default {};\n");

    const { command, problems } = await buildCommandFromFolder(dir);
    assert.deepEqual([...command.subcommands.keys()], ["good"]);
    assert.equal(problems.length, 3);
    assert.ok(problems.some((p) => p.includes("wrong-builder.js") && p.includes("SlashCommandSubcommandBuilder")));
    assert.ok(problems.some((p) => p.includes("bad-rule.js") && p.includes("cooldown")));
    assert.ok(problems.some((p) => p.includes("loose") && p.includes("_group.js")));

    const missing = await buildCommandFromFolder(path.join(paths.commands, "general", "loose-folder-without-command"));
    assert.equal(missing.command, null);

    const withOptions = path.join(paths.commands, "general", "opts");
    write(path.join(withOptions, "_command.js"), 'import { SlashCommandBuilder } from "discord.js";\nexport default { data: new SlashCommandBuilder().setName("opts").setDescription("x").addStringOption((o) => o.setName("q").setDescription("q")), execute() {} };\n');
    const rejected = await buildCommandFromFolder(withOptions);
    assert.equal(rejected.command, null);
    assert.match(rejected.problems[0], /options go in the subcommand files.*execute\(\) goes in the subcommand files/);
  });

  it("routes each subcommand to its file and checks rules layer by layer", async () => {
    const calls = [];
    const sub = (name, extra = {}) => ({ module: { execute: () => calls.push(name), ...extra } });
    const command = {
      guildOnly: true,
      subcommands: new Map([
        ["open", sub("open", { cooldown: 30 })],
        ["admin reset", { ...sub("admin reset"), group: { userPermissions: ["ManageGuild"] } }],
      ]),
    };
    const client = { commands: new Collection([["ticket", command]]), components: new ComponentRegistry() };

    await interactionCreate.execute(fakeSlash("ticket", "open"), client);
    assert.deepEqual(calls, ["open"]);

    const cooling = fakeSlash("ticket", "open");
    await interactionCreate.execute(cooling, client);
    assert.match(cooling.replies[0].content, /You can use `\/ticket open` again/);

    const dm = fakeSlash("ticket", "open", null, { inGuild: () => false, user: { id: "100000000000000009" } });
    await interactionCreate.execute(dm, client);
    assert.equal(dm.replies[0].content, "🏠 `/ticket open` only works in a server.", "the command's rules apply to its subcommands");

    const denied = fakeSlash("ticket", "reset", "admin");
    await interactionCreate.execute(denied, client);
    assert.match(denied.replies[0].content, /You need these permissions to use `\/ticket admin reset`: `ManageGuild`/);

    await interactionCreate.execute(fakeSlash("ticket", "reset", "admin", { memberPermissions: new PermissionsBitField(["ManageGuild"]) }), client);
    assert.deepEqual(calls, ["open", "admin reset"]);

    const stale = fakeSlash("ticket", "removed");
    await interactionCreate.execute(stale, client);
    assert.equal(stale.replies[0].content, "🚫 Command `ticket removed` not found.");
  });

  it("doesn't start a cooldown when a later layer blocks", async () => {
    const calls = [];
    const command = {
      cooldown: 60,
      subcommands: new Map([["ban", { module: { userPermissions: ["BanMembers"], execute: () => calls.push("ban") } }]]),
    };
    const client = { commands: new Collection([["mod", command]]) };
    await interactionCreate.execute(fakeSlash("mod", "ban"), client);
    await interactionCreate.execute(fakeSlash("mod", "ban", null, { memberPermissions: new PermissionsBitField(["BanMembers"]) }), client);
    assert.deepEqual(calls, ["ban"]);
  });

  it("routes autocomplete to the subcommand", async () => {
    const command = {
      subcommands: new Map([["find", { module: { execute() {}, autocomplete: (client, i) => i.respond([{ name: "a", value: "a" }]) } }]]),
    };
    const client = { commands: new Collection([["ticket", command]]) };
    const answers = [];
    const interaction = fakeSlash("ticket", "find", null, { isAutocomplete: () => true, respond: async (choices) => answers.push(choices) });
    await interactionCreate.execute(interaction, client);
    assert.deepEqual(answers, [[{ name: "a", value: "a" }]]);
  });
});
