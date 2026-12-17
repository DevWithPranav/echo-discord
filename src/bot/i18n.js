// Translations: one YAML file per language in `paths.locales` (default src/locales/), named after a
// Discord locale (de.yml, es-ES.yml, pt-BR.yml) or just its language (es.yml covers es-ES and es-419).
//
//   # src/locales/de.yml
//   greeting: "Hallo, {name}!"          → t(interaction, "greeting", { name })
//   tickets:
//     opened: "Ticket {id} geöffnet."   → t(interaction, "tickets.opened", { id })
//   messages:                            → the framework's own texts (same keys as `messages` in config/bot.yml)
//     cooldown: "⏳ Du kannst {command} {retry} wieder benutzen."
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { Locale } from "discord.js";
import { botConfig, formatMessage, DEFAULT_MESSAGES } from "./config.js";

const DISCORD_LOCALES = Object.values(Locale);
/** File names that work: every Discord locale, plus language-only names like "es" or "en". */
export const LOCALE_NAMES = [...new Set([...DISCORD_LOCALES, ...DISCORD_LOCALES.map((locale) => locale.split("-")[0])])];

const FRAMEWORK_KEYS = new Set([
  ...Object.keys(DEFAULT_MESSAGES).filter((key) => key !== "error").map((key) => `messages.${key}`),
  ...Object.keys(DEFAULT_MESSAGES.error).map((key) => `messages.error.${key}`),
]);

/** Flattens { a: { b: "x" } } into Map { "a.b" → "x" }, collecting values that aren't text. */
function flatten(value, prefix, into, problems) {
  for (const [key, child] of Object.entries(value ?? {})) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (child !== null && typeof child === "object" && !Array.isArray(child)) flatten(child, full, into, problems);
    else if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") into.set(full, String(child));
    else problems.push(`${full} must be text`);
  }
  return into;
}

/**
 * Reads every <locale>.yml in a folder. A missing folder means "no translations".
 * @returns {{ locales: Map<string, Map<string, string>>, problems: string[] }}
 */
export function loadTranslations(dir) {
  const locales = new Map();
  const problems = [];
  if (!fs.existsSync(dir)) return { locales, problems };

  for (const file of fs.readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)).sort()) {
    const name = file.replace(/\.ya?ml$/, "");
    const locale = LOCALE_NAMES.find((candidate) => candidate.toLowerCase() === name.toLowerCase());
    if (!locale) {
      problems.push(`${file}: "${name}" is not a Discord locale. Use one of: ${LOCALE_NAMES.join(", ")}`);
      continue;
    }
    try {
      const parsed = YAML.parse(fs.readFileSync(path.join(dir, file), "utf8")) ?? {};
      if (typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("must contain key: text pairs");
      const fileProblems = [];
      const entries = flatten(parsed, "", new Map(), fileProblems);
      for (const key of entries.keys()) {
        if (key.startsWith("messages.") && !FRAMEWORK_KEYS.has(key)) {
          fileProblems.push(`${key} is not a framework message (known: ${[...FRAMEWORK_KEYS].join(", ")})`);
          entries.delete(key);
        }
      }
      problems.push(...fileProblems.map((problem) => `${file}: ${problem}`));
      locales.set(locale, entries);
    } catch (err) {
      problems.push(`${file}: ${err.message}`);
    }
  }
  return { locales, problems };
}

let store = null;
const warnedMissing = new Set();

/** Loads (or reloads) the translations from `paths.locales`; returns the problems found. */
export function reloadTranslations(dir = botConfig.paths.locales) {
  const loaded = loadTranslations(dir);
  store = loaded.locales;
  warnedMissing.clear();
  return loaded.problems;
}

/** Replaces the loaded translations (for tests): { "de": { "greeting": "Hallo" } } or a Map. */
export function setTranslations(locales) {
  store = locales instanceof Map
    ? locales
    : new Map(Object.entries(locales).map(([locale, entries]) => [locale, flatten(entries, "", new Map(), [])]));
  warnedMissing.clear();
}

/** The locales to try for an interaction (or a locale string), most specific first. */
export function localeChain(target, config = botConfig) {
  const wanted = [];
  if (typeof target === "string") wanted.push(target);
  else if (target) {
    wanted.push(target.locale);
    if (config.translations.useServerLocale) wanted.push(target.guildLocale);
  }
  wanted.push(config.translations.defaultLocale);

  const chain = [];
  for (const locale of wanted.filter(Boolean)) {
    for (const candidate of [locale, locale.split("-")[0]]) if (!chain.includes(candidate)) chain.push(candidate);
  }
  return chain;
}

/**
 * Translates a key for an interaction (its user's language), a locale string like "de", or null
 * for the default language, and fills in {placeholders}.
 * Falls back to `fallback` and then the key itself (with a one-time warning).
 */
export function t(target, key, values = {}, { fallback, config = botConfig } = {}) {
  if (!store) reloadTranslations(config.paths.locales);
  for (const locale of localeChain(target, config)) {
    const text = store.get(locale)?.get(key);
    if (text !== undefined) return formatMessage(text, values);
  }
  if (fallback !== undefined) return formatMessage(fallback, values);
  if (!warnedMissing.has(key)) {
    warnedMissing.add(key);
    console.warn(`⚠️ No translation for "${key}" in ${localeChain(target, config).join(", ")}.`);
  }
  return key;
}

/** A framework text ("cooldown", "error.title", ...) in the user's language, or else from config/bot.yml. */
export function frameworkText(target, key, values = {}, config = botConfig) {
  const fallback = key.split(".").reduce((value, part) => value?.[part], config.messages);
  return t(target, `messages.${key}`, values, { fallback, config });
}
