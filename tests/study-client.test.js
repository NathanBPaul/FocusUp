import { test } from "node:test";
import assert from "node:assert/strict";
import { checkStudy } from "../src/study-client.js";

const message = { videoId: "ytpJdnlu9ug", title: "What is computation?", description: "", owner: "ignore" };
const sender = {
  id: "test", frameId: 0, url: "https://www.youtube.com/results?search_query=math",
  tab: { id: 2, url: "https://www.youtube.com/watch?v=ytpJdnlu9ug" },
};

function profile(activeProfileId, studyOnline) {
  globalThis.chrome = {
    runtime: { id: "test" },
    storage: { local: { get: async () => ({ activeProfileId, studyOnline }) } },
  };
}

test("only Study Mode with explicit permission can send a matching YouTube tab's text", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ decision: "allow" }); };
  for (const mode of ["focus", "personal"]) {
    profile(mode, true);
    assert.equal(await checkStudy(message, sender), "unavailable");
  }
  profile("study", undefined);
  assert.equal(await checkStudy(message, sender), "consent");
  profile("study", true);
  for (const changes of [
    { id: "other" }, { url: "https://example.com/" }, { frameId: 1 }, { tab: {} },
    { tab: { id: 2, url: "https://www.youtube.com/watch?v=abcdefghijk" } },
  ]) assert.equal(await checkStudy(message, { ...sender, ...changes }), "unavailable");
  assert.equal(calls, 0);
});

test("duplicate requests share work without keeping a local allowlist", async () => {
  profile("study", true);
  const bodies = [];
  globalThis.fetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return Response.json({ decision: "allow" });
  };
  assert.deepEqual(await Promise.all([checkStudy(message, sender), checkStudy(message, sender)]), ["allow", "allow"]);
  assert.deepEqual(bodies, [{ title: message.title, description: "" }]);
  globalThis.fetch = async () => Response.json({ decision: "maybe" });
  assert.equal(await checkStudy(message, sender), "unavailable");
  globalThis.fetch = async () => { throw Error("offline"); };
  assert.equal(await checkStudy(message, sender), "unavailable");
  globalThis.fetch = async () => Response.json({ decision: "block" });
  assert.equal(await checkStudy(message, sender), "block");
});
