import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { describe, it, before, after, afterEach } from "node:test";
import { PermissionsBitField } from "discord.js";
import { loadBotConfig, DEFAULT_MESSAGES } from "../../src/bot/config.js";
import { loadTranslations, localeChain, setTranslations, t, frameworkText } from "../../src/bot/i18n.js";
import { checkGuards } from "../../src/bot/guards.js";
import { planLocale } from "../../src/generators/templates.js";

const config = loadBotConfig(path.join(os.tmpdir(), "echo-no-such-config.yml"));
const user = (locale, guildLocale = null) => ({ locale, guildLocale });

describe("translations", () => {
  let dir;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "echo-locales-"));
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  afterEach(() => setTranslations({}));

  it("loads one file per locale and explains bad files", () => {
    fs.writeFileSync(path.join(dir, "de.yml"), 'greeting: "Hallo, {name}!"\ntickets:\n  opened: "Ticket {id} geöffnet."\nmessages:\n  cooldown: "Warte {retry}."\n  error:\n    title: Fehler\n');
    fs.writeFileSync(path.join(dir, "PT-br.yaml"), "greeting: Olá\n");
    fs.writeFileSync(path.join(dir, "xx.yml"), "greeting: ?\n");
    fs.writeFileSync(path.join(dir, "fr.yml"), "greeting: [a, b]\nmessages:\n  cooldwn: x\n");
    fs.writeFileSync(path.join(dir, "notes.txt"), "ignored");

    const { locales, problems } = loadTranslations(dir);
    assert.deepEqual([...locales.keys()].sort(), ["de", "fr", "pt-BR"]);
    assert.equal(locales.get("de").get("tickets.opened"), "Ticket {id} geöffnet.");
    assert.equal(locales.get("de").get("messages.error.title"), "Fehler");
    assert.equal(locales.get("pt-BR").get("greeting"), "Olá");
    assert.equal(problems.length, 3);
    assert.ok(problems.some((p) => p.startsWith("xx.yml") && p.includes("not a Discord locale")));
    assert.ok(problems.some((p) => p.startsWith("fr.yml") && p.includes("greeting must be text")));
    assert.ok(problems.some((p) => p.startsWith("fr.yml") && p.includes("messages.cooldwn is not a framework message")));
    assert.deepEqual(loadTranslations(path.join(dir, "missing")).problems, []);
  });

  it("tries the user's locale, its language, then the default", () => {
    assert.deepEqual(localeChain(user("es-419"), config), ["es-419", "es", "en-US", "en"]);
    assert.deepEqual(localeChain(user("de", "fr"), config), ["de", "en-US", "en"]);
    const serverToo = { ...config, translations: { ...config.translations, useServerLocale: true } };
    assert.deepEqual(localeChain(user("de", "fr"), serverToo), ["de", "fr", "en-US", "en"]);
    assert.deepEqual(localeChain("pt-BR", config), ["pt-BR", "pt", "en-US", "en"]);
    assert.deepEqual(localeChain(null, config), ["en-US", "en"]);
  });

  it("translates keys with placeholders and falls back sensibly", () => {
    setTranslations({ es: { greeting: "¡Hola, {name}!" }, "en-US": { greeting: "Hello, {name}!", only: "English only" } });
    assert.equal(t(user("es-419"), "greeting", { name: "Ana" }, { config }), "¡Hola, Ana!");
    assert.equal(t(user("ja"), "greeting", { name: "Ken" }, { config }), "Hello, Ken!");
    assert.equal(t(user("es-ES"), "only", {}, { config }), "English only");
    assert.equal(t(user("es-ES"), "nothing", {}, { config, fallback: "Fallback {n}" }), "Fallback {n}");

    const warn = console.warn;
    const warnings = [];
    console.warn = (message) => warnings.push(message);
    try {
      assert.equal(t(user("de"), "missing.key", {}, { config }), "missing.key");
      t(user("de"), "missing.key", {}, { config });
    } finally {
      console.warn = warn;
    }
    assert.equal(warnings.length, 1, "warns once per missing key");
  });

  it("translates the framework's own messages", async () => {
    setTranslations({ de: { messages: { guildOnly: "🏠 {command} geht nur auf Servern.", error: { title: "Fehler" } } } });
    assert.equal(frameworkText(user("de"), "guildOnly", { command: "`/x`" }, config), "🏠 `/x` geht nur auf Servern.");
    assert.equal(frameworkText(user("de"), "error.title", {}, config), "Fehler");
    assert.equal(frameworkText(user("de"), "error.description", {}, config), DEFAULT_MESSAGES.error.description);
    assert.equal(frameworkText(user("fr"), "guildOnly", { command: "`/x`" }, config), "🏠 `/x` only works in a server.");

    const interaction = { ...user("de"), user: { id: "1" }, inGuild: () => false, memberPermissions: new PermissionsBitField(0n) };
    assert.equal(
      await checkGuards({}, interaction, { guildOnly: true }, { key: "k", label: "`/x`", config }),
      "🏠 `/x` geht nur auf Servern."
    );
  });

  it("generates a locale file prefilled with the framework texts", () => {
    const plan = planLocale({ locale: "ES" }, { paths: { locales: dir }, messages: config.messages });
    assert.equal(plan.file, path.join(dir, "es.yml"));
    assert.match(plan.content, /es-ES, es-419/);
    fs.writeFileSync(plan.file, plan.content);
    const { locales, problems } = loadTranslations(dir);
    assert.deepEqual(problems.filter((p) => p.startsWith("es.yml")), []);
    assert.equal(locales.get("es").get("messages.cooldown"), DEFAULT_MESSAGES.cooldown);
    assert.equal(locales.get("es").get("messages.error.title"), DEFAULT_MESSAGES.error.title);

    assert.throws(() => planLocale({ locale: "klingon" }, { paths: { locales: dir }, messages: config.messages }), /not a Discord locale/);
  });
});
