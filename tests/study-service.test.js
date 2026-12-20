import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createService } from "../study-api/service.js";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../study-api/schema.sql", import.meta.url), "utf8"));
  const env = {
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return { bind: (...args) => ({
          first: async () => statement.get(...args),
          run: async () => statement.run(...args),
        }) };
      },
    },
    LIMITER: { limit: async () => ({ success: true }) },
    AI: {
      runs: 0,
      async run() {
        this.runs++;
        await new Promise(resolve => setTimeout(resolve, 10));
        return { answers: { lesson: { noul: 0.96 }, entertainment: { noul: 0.01 } } };
      },
    },
  };
  const api = createService([], "v1");
  const check = (text, service = api, headers = {}) => {
    const body = JSON.stringify(text);
    return service.fetch(new Request("https://example.org/v1/study", {
      method: "POST", body,
      headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(body)), ...headers },
    }), env, { waitUntil: () => {} });
  };
  return { env, check, api, db };
}

test("D1 shares a versioned decision across users and expires it without storing the text", async () => {
  const { env, check, db, api } = fixture();
  const text = { title: "Gravity explained" };
  const responses = await Promise.all([check(text), check(text)]);
  for (const response of responses) assert.deepEqual(await response.json(), { decision: "allow" });
  await check({ ...text, description: "" }, createService([], "v1"));
  assert.equal(env.AI.runs, 1);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM decisions").all()).includes(text.title));
  await check({ ...text, description: "Different" });
  await check(text, createService([], "v2"));
  assert.equal(env.AI.runs, 3);
  await api.scheduled({ scheduledTime: Date.now() + 8 * 86400000 }, env);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM decisions").get().n, 0);
});

test("rejected inputs, rate limits and outages never write a verdict", async () => {
  const { env, check, db } = fixture();
  const text = { title: "Gravity" };
  assert.equal((await check({ ...text, channelId: "foo" })).status, 400);
  assert.equal((await check({})).status, 400);
  assert.equal((await check(text, undefined, { origin: "https://foreign.example" })).status, 403);
  assert.equal((await check({ title: "x".repeat(8192) })).status, 413);
  env.AI.run = async () => { throw Error("quota"); };
  assert.equal((await check(text)).status, 503);
  env.LIMITER.limit = async () => ({ success: false });
  assert.equal((await check(text)).status, 429);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM decisions").get().n, 0);
});
