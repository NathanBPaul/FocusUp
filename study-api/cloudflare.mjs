import { execFileSync } from "node:child_process";
import { delimiter, resolve } from "node:path";
import { existsSync } from "node:fs";

// Commands and flags are developer constants. Never pass video text, keys or URLs via the shell.
export function wrangler(...args) {
  const cli = process.env.PATH.split(delimiter).map(dir => resolve(dir, "../wrangler/bin/wrangler.js")).find(existsSync);
  if (!cli) throw Error("Use the npm study scripts to run Wrangler.");
  return execFileSync(process.execPath, [cli, ...args], {
    encoding: "utf8", windowsHide: true,
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" },
  }).trim();
}

export function connect() {
  let account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!account) {
    const { accounts } = JSON.parse(wrangler("whoami", "--json"));
    if (accounts?.length !== 1) throw Error("Select a single CLOUDFLARE_ACCOUNT_ID.");
    account = accounts[0].id;
  }
  if (!/^[a-f\d]{32}$/i.test(account)) throw Error("Invalid account ID.");
  const token = process.env.CLOUDFLARE_API_TOKEN || JSON.parse(wrangler("auth", "token", "--json")).token;
  if (!token) throw Error("Sign in with Wrangler first.");
  async function api(path, body, method = body ? "POST" : "GET") {
    const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + account + path, {
      method,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: body && JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(30000),
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw Error(path + " (" + response.status + "): " + data.errors?.[0]?.message);
    }
    return data.result;
  }
  return { api, run: (model, input) => api("/ai/run/" + model, input) };
}
