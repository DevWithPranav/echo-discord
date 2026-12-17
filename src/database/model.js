import { randomUUID } from "node:crypto";
import { DatabaseError, ValidationError } from "./errors.js";

/** Field types a model can use. They map to a native type on every database. */
export const FIELD_TYPES = Object.freeze(["string", "text", "number", "integer", "boolean", "date", "json"]);

/** Filter operators: `{ xp: { gte: 100 } }`. A plain value means `eq`. */
export const OPERATORS = Object.freeze(["eq", "ne", "gt", "gte", "lt", "lte", "in", "notIn"]);

const UNIQUE_TYPES = new Set(["string", "number", "integer", "boolean", "date"]);
const RESERVED = new Set(["id", "createdAt", "updatedAt"]);
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;

/** "GuildSetting" → "guild_settings" */
const toTableName = (name) => {
  const snake = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  return snake.endsWith("s") ? snake : `${snake}s`;
};

const describe = (value) => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  if (value instanceof Date) return "a Date";
  return typeof value === "string" ? `"${value.length > 30 ? `${value.slice(0, 30)}…` : value}"` : typeof value;
};

const cloneDefault = (value) => (typeof value === "function" ? value() : structuredClone(value));

/** Converts a value read from any database back into the field's JS type. */
function fromDatabase(type, value) {
  if (value === null || value === undefined) return null;
  switch (type) {
    case "string":
    case "text":
      return String(value);
    case "number":
    case "integer":
      return Number(value);
    case "boolean":
      return typeof value === "boolean" ? value : Boolean(Number(value));
    case "date":
      if (value instanceof Date) return value;
      return new Date(typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value);
    case "json":
      return typeof value === "string" ? JSON.parse(value) : value;
    default:
      return value;
  }
}

/**
 * A database-independent model. Create one with `defineModel()` from `src/database/index.js`.
 * Every record gets a string `id` (UUID) and, unless `timestamps: false`, `createdAt`/`updatedAt`.
 */
export class Model {
  #getAdapter;
  #syncedFor = null;
  #syncing = null;

  constructor(name, fields, options = {}, getAdapter) {
    if (!IDENTIFIER.test(name ?? "")) {
      throw new DatabaseError(`Invalid model name "${name}". Use letters, numbers and _ (e.g. "GuildSetting").`);
    }
    if (!isPlainObject(fields)) throw new DatabaseError(`defineModel("${name}") needs an object of fields.`);

    this.name = name;
    this.table = options.table ?? toTableName(name);
    this.timestamps = options.timestamps !== false;
    if (!IDENTIFIER.test(this.table)) throw new DatabaseError(`Invalid table name "${this.table}" for model ${name}.`);

    const userFields = {};
    for (const [key, raw] of Object.entries(fields)) {
      if (!IDENTIFIER.test(key)) throw new DatabaseError(`Invalid field name "${key}" on model ${name}.`);
      if (RESERVED.has(key)) {
        throw new DatabaseError(`Model ${name} can't define "${key}" — it is added automatically.`);
      }
      const def = typeof raw === "string" ? { type: raw } : { ...raw };
      if (!FIELD_TYPES.includes(def.type)) {
        throw new DatabaseError(
          `Field ${name}.${key} has type "${def.type}". Use one of: ${FIELD_TYPES.join(", ")}.`
        );
      }
      if (def.unique && !UNIQUE_TYPES.has(def.type)) {
        throw new DatabaseError(`Field ${name}.${key}: "${def.type}" fields can't be unique.`);
      }
      userFields[key] = Object.freeze(def);
    }

    this.fields = Object.freeze(userFields);
    this.columns = Object.freeze({
      id: Object.freeze({ type: "string", primary: true, required: true }),
      ...userFields,
      ...(this.timestamps
        ? { createdAt: Object.freeze({ type: "date" }), updatedAt: Object.freeze({ type: "date" }) }
        : {}),
    });
    this.#getAdapter = getAdapter;
  }

  // ───────────────────────── public API ─────────────────────────

  /** Inserts a record and returns it (with its generated `id`). */
  async create(data) {
    const row = this.#prepareWrite(data, true);
    const adapter = await this.#adapter();
    await adapter.insert(this, row);
    return { ...row };
  }

  /** Returns every matching record. Options: `{ sort: { xp: "desc" }, limit, offset }`. */
  async find(where = {}, options = {}) {
    const conditions = this.#parseWhere(where);
    const query = this.#parseOptions(options);
    const adapter = await this.#adapter();
    const rows = await adapter.select(this, conditions, query);
    return rows.map((row) => this.#fromRow(row));
  }

  /** Returns the first matching record, or null. */
  async findOne(where = {}, options = {}) {
    const [record] = await this.find(where, { ...options, limit: 1 });
    return record ?? null;
  }

  /** Returns the record with this id, or null. */
  async findById(id) {
    if (typeof id !== "string" || id === "") return null;
    return this.findOne({ id });
  }

  /** Counts matching records. */
  async count(where = {}) {
    const conditions = this.#parseWhere(where);
    const adapter = await this.#adapter();
    return adapter.count(this, conditions);
  }

  /** Updates every matching record and returns how many matched. Pass `{}` to update all. */
  async update(where, changes) {
    this.#requireWhere("update", where);
    const conditions = this.#parseWhere(where);
    const row = this.#prepareWrite(changes, false);
    const adapter = await this.#adapter();
    return adapter.update(this, conditions, row);
  }

  /** Adds `by` (default 1, may be negative) to a number field. Returns how many records matched. */
  async increment(where, field, by = 1) {
    this.#requireWhere("increment", where);
    const def = this.fields[field];
    if (!def) throw this.#unknownField(field);
    if (def.type !== "number" && def.type !== "integer") {
      throw new ValidationError(`${this.name}.${field} is not a number field, so it can't be incremented.`);
    }
    const valid = def.type === "integer" ? Number.isSafeInteger(by) : Number.isFinite(by);
    if (!valid) throw new ValidationError(`increment amount for ${this.name}.${field} must be ${def.type === "integer" ? "an integer" : "a number"}.`);

    const conditions = this.#parseWhere(where);
    const extra = this.timestamps ? { updatedAt: new Date() } : {};
    const adapter = await this.#adapter();
    return adapter.increment(this, conditions, field, by, extra);
  }

  /** Deletes every matching record and returns how many were deleted. Pass `{}` to delete all. */
  async delete(where) {
    this.#requireWhere("delete", where);
    const conditions = this.#parseWhere(where);
    const adapter = await this.#adapter();
    return adapter.remove(this, conditions);
  }

  /** Finds a record, or creates it from the filter plus `defaults`. Returns `{ record, created }`. */
  async findOrCreate(where, defaults = {}) {
    const existing = await this.findOne(where);
    if (existing) return { record: existing, created: false };
    const record = await this.create({ ...this.#equalityValues("findOrCreate", where), ...defaults });
    return { record, created: true };
  }

  /**
   * Updates the matching record, or creates it if none exists. Returns the record.
   * Not atomic: use a unique field in `where` so a race can't create duplicates.
   */
  async upsert(where, data) {
    this.#requireWhere("upsert", where);
    const seed = this.#equalityValues("upsert", where);
    const matched = await this.update(where, data);
    if (matched > 0) return this.findOne(where);
    return this.create({ ...seed, ...data });
  }

  /** Creates the table/collection and any missing columns now (normally done at startup). */
  async sync() {
    await this.#adapter();
  }

  // ───────────────────────── internals ─────────────────────────

  async #adapter() {
    const adapter = this.#getAdapter();
    if (this.#syncedFor !== adapter) {
      this.#syncing ??= (adapter.autoSync ? adapter.sync(this) : Promise.resolve())
        .then(() => {
          this.#syncedFor = adapter;
        })
        .finally(() => {
          this.#syncing = null;
        });
      await this.#syncing;
    }
    return adapter;
  }

  #unknownField(key) {
    return new ValidationError(
      `Unknown field "${key}" on model ${this.name}. Fields: ${Object.keys(this.columns).join(", ")}.`
    );
  }

  #requireWhere(method, where) {
    if (where === undefined || where === null) {
      throw new ValidationError(`${this.name}.${method}() needs a filter. Pass {} to affect every record.`);
    }
  }

  #checkValue(key, def, value) {
    if (value === null || value === undefined) return null;
    const fail = (expected) =>
      new ValidationError(`${this.name}.${key} must be ${expected} (got ${describe(value)}).`);

    switch (def.type) {
      case "string":
      case "text":
        if (typeof value !== "string") throw fail("a string");
        return value;
      case "number":
        if (typeof value !== "number" || !Number.isFinite(value)) throw fail("a number");
        return value;
      case "integer":
        if (!Number.isSafeInteger(value)) throw fail("an integer");
        return value;
      case "boolean":
        if (typeof value !== "boolean") throw fail("true or false");
        return value;
      case "date": {
        const date =
          value instanceof Date ? value : typeof value === "string" || typeof value === "number" ? new Date(value) : null;
        if (!date || Number.isNaN(date.getTime())) throw fail("a Date or date string");
        return date;
      }
      case "json":
        try {
          if (JSON.stringify(value) === undefined) throw new Error();
        } catch {
          throw fail("JSON-serialisable");
        }
        return value;
      default:
        return value;
    }
  }

  #prepareWrite(data, creating) {
    if (!isPlainObject(data)) {
      throw new ValidationError(`${this.name}.${creating ? "create" : "update"}() needs an object of values.`);
    }

    const out = {};
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      if (key === "id") {
        if (!creating) throw new ValidationError(`${this.name}.id can't be changed.`);
        if (typeof value !== "string" || value === "") throw new ValidationError(`${this.name}.id must be a non-empty string.`);
        out.id = value;
        continue;
      }
      if (this.timestamps && (key === "createdAt" || key === "updatedAt")) {
        throw new ValidationError(`${this.name}.${key} is set automatically.`);
      }
      const def = this.fields[key];
      if (!def) throw this.#unknownField(key);
      out[key] = this.#checkValue(key, def, value);
    }

    if (creating) {
      out.id ??= randomUUID();
      for (const [key, def] of Object.entries(this.fields)) {
        if (out[key] === undefined && def.default !== undefined) out[key] = this.#checkValue(key, def, cloneDefault(def.default));
        out[key] ??= null;
        if (out[key] === null && def.required) throw new ValidationError(`${this.name}.${key} is required.`);
      }
      if (this.timestamps) {
        const now = new Date();
        out.createdAt = now;
        out.updatedAt = now;
      }
    } else {
      if (Object.keys(out).length === 0) throw new ValidationError(`${this.name}.update() got no fields to change.`);
      for (const [key, value] of Object.entries(out)) {
        if (value === null && this.fields[key].required) throw new ValidationError(`${this.name}.${key} is required.`);
      }
      if (this.timestamps) out.updatedAt = new Date();
    }
    return out;
  }

  #parseWhere(where) {
    if (!isPlainObject(where)) throw new ValidationError(`${this.name} filters must be an object, e.g. { userId: "123" }.`);

    const conditions = [];
    for (const [field, condition] of Object.entries(where)) {
      const def = this.columns[field];
      if (!def) throw this.#unknownField(field);
      if (def.type === "json") throw new ValidationError(`${this.name}.${field} is a json field and can't be used in filters.`);

      if (!isPlainObject(condition)) {
        if (condition === undefined) throw new ValidationError(`${this.name} filter "${field}" is undefined.`);
        conditions.push({ field, type: def.type, op: "eq", value: this.#checkValue(field, def, condition) });
        continue;
      }

      const ops = Object.keys(condition);
      if (ops.length === 0) throw new ValidationError(`${this.name} filter "${field}" has no operator.`);
      for (const op of ops) {
        if (!OPERATORS.includes(op)) {
          throw new ValidationError(`Unknown filter operator "${op}" on ${this.name}.${field}. Use: ${OPERATORS.join(", ")}.`);
        }
        let value = condition[op];
        if (op === "in" || op === "notIn") {
          if (!Array.isArray(value)) throw new ValidationError(`${this.name}.${field} "${op}" needs an array.`);
          value = value.map((item) => {
            if (item === null || item === undefined) throw new ValidationError(`${this.name}.${field} "${op}" can't contain null.`);
            return this.#checkValue(field, def, item);
          });
        } else if (value === null || value === undefined) {
          if (op !== "eq" && op !== "ne") throw new ValidationError(`${this.name}.${field} "${op}" can't compare with null.`);
          value = null;
        } else {
          value = this.#checkValue(field, def, value);
        }
        conditions.push({ field, type: def.type, op, value });
      }
    }
    return conditions;
  }

  #parseOptions({ sort, limit, offset } = {}) {
    const order = [];
    if (sort !== undefined) {
      if (!isPlainObject(sort)) throw new ValidationError(`${this.name} sort must look like { createdAt: "desc" }.`);
      for (const [field, direction] of Object.entries(sort)) {
        if (!this.columns[field]) throw this.#unknownField(field);
        const dir = String(direction).toLowerCase();
        if (!["asc", "desc", "1", "-1"].includes(dir)) throw new ValidationError(`Sort direction for ${field} must be "asc" or "desc".`);
        order.push({ field, dir: dir === "desc" || dir === "-1" ? "desc" : "asc" });
      }
    }
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) throw new ValidationError("limit must be a positive integer.");
    if (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0)) throw new ValidationError("offset must be 0 or more.");
    return { sort: order, limit, offset };
  }

  #equalityValues(method, where) {
    if (!isPlainObject(where)) throw new ValidationError(`${this.name}.${method}() needs a filter object.`);
    const values = {};
    for (const [field, value] of Object.entries(where)) {
      if (isPlainObject(value)) {
        throw new ValidationError(`${this.name}.${method}() filters must be plain values (no operators like "${Object.keys(value)[0]}").`);
      }
      values[field] = value;
    }
    return values;
  }

  #fromRow(row) {
    const record = {};
    for (const [key, def] of Object.entries(this.columns)) record[key] = fromDatabase(def.type, row[key]);
    return record;
  }
}
