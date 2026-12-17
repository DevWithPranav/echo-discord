import { DatabaseError } from "../errors.js";

const API_BASE = "https://api.cloudflare.com/client/v4";

/**
 * Replaces `?` placeholders whose value is null with a literal NULL and turns every other
 * value into a string: the D1 REST API declares `params` as an array of strings.
 * SQLite's type affinity converts them back to numbers in numeric columns/comparisons.
 */
export function prepareParams(sql, params = []) {
  let out = "";
  let index = 0;
  let quote = null;
  const bound = [];

  for (const char of sql) {
    if (quote) {
      if (char === quote) quote = null;
      out += char;
    } else if (char === "'" || char === '"' || char === "`") {
      quote = char;
      out += char;
    } else if (char === "?") {
      const value = params[index++];
      if (value === null || value === undefined) {
        out += "NULL";
      } else {
        out += "?";
        bound.push(typeof value === "boolean" ? (value ? "1" : "0") : String(value));
      }
    } else {
      out += char;
    }
  }

  if (index !== params.length) {
    throw new DatabaseError(`D1: query has ${index} placeholders but ${params.length} values were given.`);
  }
  return { sql: out, params: bound };
}

const HINTS = {
  401: "Check CLOUDFLARE_API_TOKEN.",
  403: 'Check that CLOUDFLARE_API_TOKEN has the "D1 Write" (or D1 Edit) permission for this account.',
  404: "Check CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_D1_DATABASE_ID.",
};

/**
 * Minimal client for Cloudflare D1's HTTP query API.
 * `query(sql, params)` resolves to `{ rows, changes, meta }`.
 */
export function createD1Client({ accountId, databaseId, apiToken, timeoutMs = 30_000, logger } = {}) {
  const url = `${API_BASE}/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`;

  async function query(sql, params = []) {
    const body = prepareParams(sql, params);
    logger?.debug?.(`D1 >> ${body.sql} ${body.params.length ? JSON.stringify(body.params) : ""}`);

    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Number(timeoutMs)),
      });
    } catch (err) {
      const reason = err?.name === "TimeoutError" ? `timed out after ${timeoutMs} ms` : err?.cause?.message || err?.message;
      throw new DatabaseError(`D1 request failed: ${reason}`, { cause: err });
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // non-JSON error page; handled below
    }

    if (!response.ok || !payload?.success) {
      const details = payload?.errors?.map((e) => `${e.message}${e.code ? ` (code ${e.code})` : ""}`).join("; ");
      const hint = HINTS[response.status] ? ` ${HINTS[response.status]}` : "";
      throw new DatabaseError(`D1 query failed (HTTP ${response.status}): ${details || response.statusText}.${hint}`);
    }

    const result = payload.result?.[0] ?? {};
    if (result.success === false) {
      throw new DatabaseError(`D1 query failed: ${result.error ?? "unknown error"}`);
    }
    return { rows: result.results ?? [], changes: Number(result.meta?.changes ?? 0), meta: result.meta ?? {} };
  }

  return { query };
}
