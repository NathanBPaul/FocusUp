import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

test("manifest resources and worker imports exist and bundled scripts parse", async () => {
  const root = new URL("../", import.meta.url);
  const manifest = JSON.parse(await readFile(new URL("manifest.json", root), "utf8"));
  const scripts = new Set([manifest.background.service_worker]);
  const resources = new Set([manifest.action.default_popup, ...Object.values(manifest.icons)]);
  for (const entry of manifest.content_scripts) {
    entry.js.forEach(path => scripts.add(path));
    entry.css.forEach(path => resources.add(path));
  }
  for (const entry of manifest.web_accessible_resources) entry.resources.forEach(path => resources.add(path));
  const visited = new Set();
  async function checkScript(url) {
    if (visited.has(url.href)) return;
    visited.add(url.href);
    const code = await readFile(url, "utf8");
    const result = spawnSync(process.execPath, ["--check", fileURLToPath(url)], { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, url.pathname + ": " + (result.stderr || result.error || ""));
    for (const match of code.matchAll(/^import\s+(?:.*?\s+from\s+)?["'](\.[^"']+)["']/gm)) {
      await checkScript(new URL(match[1], url));
    }
  }
  for (const path of resources) await access(new URL(path, root));
  for (const path of scripts) await checkScript(new URL(path, root));
});
