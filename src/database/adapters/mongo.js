import logger from "../../logger.js";
import { DatabaseError, describeError } from "../errors.js";

/** Adapter for MongoDB through mongoose. Records use a UUID string as `_id`, exposed as `id`. */
export async function createMongoAdapter({ connection: c, logging, sync }) {
  const { default: mongoose } = await import("mongoose");
  const { Schema } = mongoose;

  let connection;
  try {
    connection = await mongoose
      .createConnection(c.uri, { dbName: c.database || undefined, serverSelectionTimeoutMS: 10_000 })
      .asPromise();
  } catch (err) {
    throw new DatabaseError(`Could not connect to MongoDB: ${describeError(err)}`, { cause: err });
  }
  if (logging) connection.set("debug", true);

  const TYPES = {
    string: String,
    text: String,
    number: Number,
    integer: Number,
    boolean: Boolean,
    date: Date,
    json: Schema.Types.Mixed,
  };

  const compiled = new Map();
  const mongoModel = (model) => {
    if (compiled.has(model)) return compiled.get(model);
    const definition = { _id: { type: String } };
    for (const [name, def] of Object.entries(model.columns)) {
      if (name === "id") continue;
      definition[name] = { type: TYPES[def.type], unique: Boolean(def.unique), index: Boolean(def.index) || undefined };
    }
    const schema = new Schema(definition, {
      collection: model.table,
      versionKey: false,
      autoIndex: false,
      minimize: false,
    });
    const compiledModel = connection.model(model.name, schema);
    compiled.set(model, compiledModel);
    return compiledModel;
  };

  const key = (field) => (field === "id" ? "_id" : field);

  const OPS = { eq: "$eq", ne: "$ne", gt: "$gt", gte: "$gte", lt: "$lt", lte: "$lte", in: "$in", notIn: "$nin" };
  const toFilter = (conditions) => {
    const filter = {};
    for (const { field, op, value } of conditions) {
      const k = key(field);
      filter[k] ??= {};
      filter[k][OPS[op]] = value;
    }
    return filter;
  };

  const toRecord = ({ _id, ...rest }) => ({ id: _id, ...rest });

  return {
    autoSync: sync,
    raw: connection,

    async sync(model) {
      const M = mongoModel(model);
      try {
        await M.createCollection();
      } catch (err) {
        if (err?.codeName !== "NamespaceExists") throw err;
      }
      await M.createIndexes();
      logger.debug(`Database >> collection "${model.table}" ready for model ${model.name}`);
    },

    async insert(model, row) {
      const { id, ...rest } = row;
      await mongoModel(model).create({ _id: id, ...rest });
    },

    async select(model, conditions, { sort, limit, offset }) {
      const query = mongoModel(model).find(toFilter(conditions));
      if (sort.length) query.sort(Object.fromEntries(sort.map(({ field, dir }) => [key(field), dir === "desc" ? -1 : 1])));
      if (offset) query.skip(offset);
      if (limit !== undefined) query.limit(limit);
      return (await query.lean()).map(toRecord);
    },

    async update(model, conditions, changes) {
      const result = await mongoModel(model).updateMany(toFilter(conditions), { $set: changes });
      return result.matchedCount;
    },

    async increment(model, conditions, field, by, extra) {
      // Pipeline update so a null/missing field counts as 0 (same as SQL's coalesce). It goes through
      // the native driver because mongoose would try to cast the pipeline expressions.
      const result = await mongoModel(model).collection.updateMany(toFilter(conditions), [
        { $set: { ...extra, [field]: { $add: [{ $ifNull: ["$" + field, 0] }, by] } } },
      ]);
      return result.matchedCount;
    },

    async remove(model, conditions) {
      const result = await mongoModel(model).deleteMany(toFilter(conditions));
      return result.deletedCount;
    },

    count: (model, conditions) => mongoModel(model).countDocuments(toFilter(conditions)),

    close: () => connection.close(),
  };
}
