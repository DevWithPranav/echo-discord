import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApplicationCommandType } from "discord.js";
import { ComponentRegistry, commandKey, compileCustomId } from "../../src/bot/registry.js";

describe("command keys", () => {
  it("keeps slash commands under their name and separates context menus", () => {
    assert.equal(commandKey(ApplicationCommandType.ChatInput, "ping"), "ping");
    assert.equal(commandKey(ApplicationCommandType.User, "Report"), "user:Report");
    assert.equal(commandKey(ApplicationCommandType.Message, "Report"), "message:Report");
  });
});

describe("component customId matching", () => {
  const handler = (customId) => ({ customId, execute() {} });

  it("matches exact IDs without params", () => {
    const registry = new ComponentRegistry();
    const confirm = handler("confirm");
    registry.add(confirm);
    assert.deepEqual(registry.match("confirm"), { component: confirm, params: {} });
    assert.equal(registry.match("confirm:1"), null);
    assert.equal(registry.match("confir"), null);
  });

  it("fills {placeholders} from the customId", () => {
    const registry = new ComponentRegistry();
    const close = handler("ticket:close:{id}");
    const move = handler("move:{from}-{to}");
    registry.add(close);
    registry.add(move);
    assert.deepEqual(registry.match("ticket:close:42"), { component: close, params: { id: "42" } });
    assert.deepEqual(registry.match("ticket:close:a:b"), { component: close, params: { id: "a:b" } });
    assert.deepEqual(registry.match("move:3-7"), { component: move, params: { from: "3", to: "7" } });
    assert.equal(registry.match("ticket:close:"), null, "a placeholder needs at least one character");
    assert.equal(registry.match("xticket:close:1"), null, "templates are anchored");
  });

  it("treats regex characters in templates literally", () => {
    const registry = new ComponentRegistry();
    registry.add(handler("a.b+{n}"));
    assert.ok(registry.match("a.b+1"));
    assert.equal(registry.match("axbb1"), null);
  });

  it("supports regular expressions with named groups", () => {
    const registry = new ComponentRegistry();
    const page = handler(/^page-(?<n>\d+)$/);
    registry.add(page);
    assert.deepEqual(registry.match("page-12"), { component: page, params: { n: "12" } });
    assert.equal(registry.match("page-x"), null);
  });

  it("prefers exact IDs, then the most specific template", () => {
    const registry = new ComponentRegistry();
    const generic = handler("ticket:{action}:{id}");
    const close = handler("ticket:close:{id}");
    const exact = handler("ticket:close:all");
    const regex = handler(/^ticket:.*$/);
    registry.add(regex);
    registry.add(generic);
    registry.add(close);
    registry.add(exact);
    assert.equal(registry.match("ticket:close:all").component, exact);
    assert.equal(registry.match("ticket:close:9").component, close);
    assert.equal(registry.match("ticket:open:9").component, generic);
    assert.equal(registry.match("ticket:x").component, regex);
    assert.equal(registry.size, 4);
  });

  it("reports when a customId is registered twice", () => {
    const registry = new ComponentRegistry();
    assert.equal(registry.add(handler("a")), undefined);
    assert.equal(registry.add(handler("a")), "a");
    assert.equal(registry.add(handler("b:{id}")), undefined);
    assert.equal(registry.add(handler("b:{id}")), "b:{id}");
    assert.equal(registry.size, 2);
  });

  it("rejects customIds it can't use", () => {
    assert.throws(() => compileCustomId(""), /non-empty/);
    assert.throws(() => compileCustomId(42), /non-empty/);
    assert.throws(() => compileCustomId("a:{id}:{id}"), /twice/);
    assert.throws(() => compileCustomId("a:{"), /placeholder/);
  });
});
