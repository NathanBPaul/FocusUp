import { connect } from "./cloudflare.mjs";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const { api } = connect();
let host;
try {
  host = await api("/workers/subdomain");
} catch (error) {
  if (!error.message.includes("do not have a workers.dev subdomain") || !process.argv.includes("--register")) throw error;
  const subdomain = "focusup-" + randomBytes(5).toString("hex");
  host = await api("/workers/subdomain", { subdomain }, "PUT");
}
if (!host?.subdomain) throw Error("No Workers subdomain available.");
const name = "focusup-study-cache";
const databases = await api("/d1/database?name=" + name);
const db = databases.find(entry => entry.name === name) || await api("/d1/database", { name });
if (!/^[a-f0-9-]{36}$/.test(db.uuid)) throw Error("Missing D1 ID");
const sql = await readFile("study-api/schema.sql", "utf8");
await api("/d1/database/" + db.uuid + "/query", { sql });
await writeFile("study-api/account.json", JSON.stringify({ subdomain: host.subdomain, database: db.uuid }));
console.log("Worker address and Study cache ready.");
