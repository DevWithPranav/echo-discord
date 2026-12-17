/** Base error for anything the database layer reports (config, connection, queries). */
export class DatabaseError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "DatabaseError";
  }
}

/** Thrown when data passed to a model doesn't match its field definitions. */
export class ValidationError extends DatabaseError {
  constructor(message, options) {
    super(message, options);
    this.name = "DatabaseValidationError";
  }
}

/** Best-effort readable message for driver errors (some, like AggregateError, have an empty message). */
export function describeError(err) {
  if (!err) return "Unknown error";
  if (err.message) return err.message;
  if (Array.isArray(err.errors) && err.errors.length) {
    return err.errors.map((e) => e?.message || e?.code || String(e)).join("; ");
  }
  return err.code || String(err);
}
