import { test } from "node:test";
import assert from "node:assert/strict";

const events = {};
let stored = {};
const activated = [];
let rejectActivation = false;
const tabs = new Map([[1, { id: 1, windowId: 5 }], [2, { id: 2, windowId: 5 }]]);
globalThis.chrome = {
  runtime: { id: "focusup", getURL: path => "chrome-extension://focusup/" + path },
  storage: { session: {
    get: async () => structuredClone(stored),
    set: async values => { stored = structuredClone(values); },
  } },
  tabs: {
    get: async id => { if (!tabs.has(id)) throw new Error("Closed"); return tabs.get(id); },
    update: async id => {
      if (!tabs.has(id)) throw new Error("Closed");
      if (rejectActivation) { rejectActivation = false; throw new Error("Tabs cannot be edited right now"); }
      activated.push(id);
    },
    onActivated: { addListener: fn => { events.activate = fn; } },
    onRemoved: { addListener: fn => { events.remove = fn; } },
    onUpdated: { addListener: fn => { events.update = fn; } },
  },
};
const { handleCountdownMessage } = await import("../src/block-tab.js");
const sender = { id: "focusup", frameId: 0, tab: { id: 1 }, url: "https://www.youtube.com/shorts/abc" };
const settle = () => new Promise(resolve => setImmediate(resolve));
function send(values, from = sender) {
  return new Promise(resolve => handleCountdownMessage({ type: "focusup-countdown", token: "first", ...values }, from, resolve));
}

test("countdown returns to its tab, persists across worker reload, and releases safely", async () => {
  await send({ until: Date.now() + 10000 });
  events.activate({ tabId: 2, windowId: 5 });
  await settle();
  assert.deepEqual(activated, [1]);
  events.activate({ tabId: 3, windowId: 6 });
  await settle();
  assert.equal(activated.length, 1);
  await import("../src/block-tab.js?restart");
  events.activate({ tabId: 2, windowId: 5 });
  await settle();
  assert.deepEqual(activated, [1, 1]);
  await send({ token: "second", until: Date.now() + 10000 });
  await send({ until: 0 });
  assert.equal(stored.countdownTabs.length, 1, "An old document cannot release a new countdown");
  await send({ token: "second", until: 0 });
  events.activate({ tabId: 2, windowId: 5 });
  await settle();
  assert.equal(activated.length, 2);

  await send({ until: Date.now() + 10000 });
  stored.countdownTabs[0].until = Date.now() - 1;
  events.activate({ tabId: 2, windowId: 5 });
  await settle();
  assert.equal(activated.length, 2, "An expired countdown cannot trap tabs");
  await send({ until: Date.now() + 10000 });
  rejectActivation = true;
  events.activate({ tabId: 2, windowId: 5 });
  await settle();
  assert.equal(stored.countdownTabs.length, 1, "A temporary tab-strip error must retain the countdown");
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(activated.at(-1), 1, "Retry returns to the blocked tab");
  await send({ until: Date.now() + 10000 });
  events.update(1, { status: "loading" });
  await settle();
  assert.equal(stored.countdownTabs.length, 1, "Loading updates must not erase a visible countdown");
  events.update(1, { status: "loading", url: "https://www.youtube.com/" });
  await settle();
  assert.equal(stored.countdownTabs.length, 1, "The countdown persists through same-site navigation");
  events.update(1, { url: "https://example.com/" });
  await settle();
  assert.equal(stored.countdownTabs.length, 0);
  await send({ until: Date.now() + 10000 });
  events.remove(1);
  await settle();
  assert.equal(stored.countdownTabs.length, 0);
  assert.equal(handleCountdownMessage({ type: "focusup-countdown", token: "x" }, { ...sender, frameId: 2 }, () => {}), false);
  assert.equal(handleCountdownMessage({ type: "focusup-countdown", token: "x" }, { ...sender, url: "https://example.com" }, () => {}), false);
});
