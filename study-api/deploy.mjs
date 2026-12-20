import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { connect, wrangler } from "./cloudflare.mjs";
import { loadIndex } from "./classifier.js";

const { database, subdomain } = JSON.parse(await readFile("study-api/account.json", "utf8"));
if (!/^[a-f0-9-]{36}$/.test(database) || !/^[a-z0-9-]+$/.test(subdomain)) throw Error("Invalid deployment settings.");
const hash = createHash("sha256");
for (const file of ["study-api/classifier.js", "study-api/service.js", "src/core/study-text.js", "study-api/references.bin"]) {
  const bytes = await readFile(file);
  if (file.endsWith(".bin") && loadIndex(bytes).length < 10) throw Error("Missing reference library.");
  hash.update(bytes);
}
const config = {
  name: "focusup-study", main: "worker.js", compatibility_date: "2025-09-01", workers_dev: true,
  preview_urls: false,
  rules: [{ type: "Data", globs: ["**/*.bin"], fallthrough: true }],
  ai: { binding: "AI" },
  d1_databases: [{ binding: "DB", database_name: "focusup-study-cache", database_id: database }],
  triggers: { crons: ["21 * * * *"] },
  ratelimits: [{ name: "LIMITER", namespace_id: "925182", simple: { limit: 90, period: 60 } }],
  define: { POLICY_VERSION: JSON.stringify(hash.digest("hex")) },
};
await writeFile("study-api/wrangler.json", JSON.stringify(config, null, 2));
const args = ["deploy", "--config", "study-api/wrangler.json"];
if (process.argv.includes("--dry-run")) {
  console.log(wrangler(...args, "--dry-run"));
} else {
  const cloud = connect();
  if ((await cloud.api("/workers/subdomain")).subdomain !== subdomain) throw Error("Cloudflare account mismatch.");
  const endpoint = "https://focusup-study." + subdomain + ".workers.dev/v1/study";
  console.log(wrangler(...args));
  for (const [title, expected] of [["Deriving the quadratic formula step by step", "allow"],
    ["Last person to leave my island wins $500,000", "block"]]) {
    for (let i = 0; i < 6; i++) {
      try {
        const response = await fetch(endpoint, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, description: "" }), signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw Error("HTTP " + response.status);
        const { decision } = await response.json();
        console.log(title, decision);
        if (expected === "allow" ? decision !== "allow" : !["block", "uncertain"].includes(decision)) {
          throw Error("Unexpected classification");
        }
        break;
      } catch (error) {
        if (i === 5) throw error;
        await new Promise(done => setTimeout(done, 4000));
      }
    }
  }
  await writeFile("src/study-endpoint.js",
    "// Public Worker endpoint. Credentials stay on Cloudflare.\nexport const studyEndpoint = " + JSON.stringify(endpoint) + ";\n");
}
