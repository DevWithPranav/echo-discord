import { ApplicationCommandType } from "discord.js";

/**
 * The key a command is stored under in client.commands. Slash commands use their name,
 * so client.commands.get("ping") works; context menus are prefixed with their type,
 * because a slash command and a context menu may share a name.
 */
export function commandKey(type, name) {
  if (type === ApplicationCommandType.User) return `user:${name}`;
  if (type === ApplicationCommandType.Message) return `message:${name}`;
  return name;
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TEMPLATE_PARAM = /\{(\w+)\}/g;

/**
 * Turns a component's `customId` into a matcher:
 *   "confirm"            matches exactly "confirm"
 *   "ticket:close:{id}"  matches "ticket:close:42" with params { id: "42" }
 *   /^page-(?<n>\d+)$/   matches with the regular expression; named groups become params
 */
export function compileCustomId(customId) {
  if (customId instanceof RegExp) {
    return { source: String(customId), pattern: customId, specificity: -1 };
  }
  if (typeof customId !== "string" || !customId) throw new Error("customId must be a non-empty string or a RegExp");
  if (!customId.includes("{")) return { source: customId, exact: customId };

  const names = [];
  let pattern = "^";
  let last = 0;
  for (const match of customId.matchAll(TEMPLATE_PARAM)) {
    if (names.includes(match[1])) throw new Error(`customId "${customId}" uses {${match[1]}} twice`);
    names.push(match[1]);
    pattern += escapeRegExp(customId.slice(last, match.index)) + `(?<${match[1]}>.+?)`;
    last = match.index + match[0].length;
  }
  pattern += escapeRegExp(customId.slice(last)) + "$";
  if (names.length === 0) throw new Error(`customId "${customId}" has a "{" but no {name} placeholder`);

  // More fixed text = more specific, so "ticket:close:{id}" wins over "ticket:{action}:{id}".
  const specificity = customId.replace(TEMPLATE_PARAM, "").length;
  return { source: customId, pattern: new RegExp(pattern, "s"), specificity };
}

/** Holds the loaded components and finds the one that handles a customId. */
export class ComponentRegistry {
  #exact = new Map();
  #patterns = [];

  /** Adds a component; returns the source of the component it replaced, if any. */
  add(component) {
    const matcher = { ...compileCustomId(component.customId), component };
    if (matcher.exact !== undefined) {
      const previous = this.#exact.get(matcher.exact);
      this.#exact.set(matcher.exact, matcher);
      return previous?.source;
    }
    const index = this.#patterns.findIndex((other) => other.source === matcher.source);
    const previous = index >= 0 ? this.#patterns.splice(index, 1)[0] : undefined;
    this.#patterns.push(matcher);
    // Stable sort: equally specific patterns keep their load order.
    this.#patterns.sort((a, b) => b.specificity - a.specificity);
    return previous?.source;
  }

  /** @returns {{ component: object, params: Record<string, string> } | null} */
  match(customId) {
    const exact = this.#exact.get(customId);
    if (exact) return { component: exact.component, params: {} };
    for (const matcher of this.#patterns) {
      const result = matcher.pattern.exec(customId);
      if (result) return { component: matcher.component, params: { ...(result.groups ?? {}) } };
    }
    return null;
  }

  get size() {
    return this.#exact.size + this.#patterns.length;
  }

  values() {
    return [...this.#exact.values(), ...this.#patterns].map((matcher) => matcher.component);
  }

  clear() {
    this.#exact.clear();
    this.#patterns.length = 0;
  }
}
