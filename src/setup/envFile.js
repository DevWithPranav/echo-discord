import fs from "node:fs";

/** Quotes a value only when dotenv would otherwise misread it (spaces, #, quotes…). */
function formatValue(value) {
  if (!/[\s#'"`\\]/.test(value)) return value;
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"')) return `"${value}"`;
  return `\`${value}\``;
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Sets KEY=value pairs in an .env file, replacing existing keys in place and
 * appending new ones at the end. Comments and other lines are left untouched.
 */
export function setEnvValues(file, values) {
  let text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const appended = [];

  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    const line = `${key}=${formatValue(String(value))}`;
    const pattern = new RegExp(`^${escapeRegExp(key)}=.*$`, "m");
    if (pattern.test(text)) text = text.replace(pattern, () => line);
    else appended.push(line);
  }

  if (appended.length) {
    if (text && !text.endsWith(eol)) text += eol;
    text += `${eol}# Added by npm run setup${eol}${appended.join(eol)}${eol}`;
  }
  fs.writeFileSync(file, text);
}
