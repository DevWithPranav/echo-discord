import { defineModel } from "../index.js";

/**
 * Example model. Works the same on every database in config/database.yml.
 * Every record also gets `id`, `createdAt` and `updatedAt` automatically.
 *
 * Field types: string, text, number, integer, boolean, date, json
 * Field options: required, unique, index, default (value or function), length (string only)
 */
export default defineModel("User", {
  userId: { type: "string", required: true, unique: true },
  username: { type: "string", required: true },
  xp: { type: "integer", default: 0 },
  roles: { type: "json", default: () => [] },
});
