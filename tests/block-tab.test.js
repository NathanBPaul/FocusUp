import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../src/block-tab.js", import.meta.url), "utf8");
const settle = () => new Promise(resolve => setImmediate(resolve));

async function createHarness(initialLocks = []) {
  const events = {};
  const timers = new Map();
  const activated = [];
  const focused = [];
  let now = 100000;
  let nextTimer = 0;
  let focusedWindow = 5;
  let activationFailures = 0;
  let focusFailures = 0;
  let beforeSave;
  let stored = { countdownTabs: structuredClone(initialLocks) };
  const tabs = new Map([
    [1, { id: 1, windowId: 5, active: true, url: "https://www.youtube.com/shorts/abc", incognito: false }],
    [2, { id: 2, windowId: 5, active: false, url: "chrome://newtab/", incognito: false }],
    [3, { id: 3, windowId: 6, active: true, url: "chrome://newtab/", incognito: false }],
  ]);
  const windows = new Map([
    [5, { id: 5, type: "normal", incognito: false }],
    [6, { id: 6, type: "normal", incognito: false }],
  ]);
  const listener = name => ({ addListener: fn => { events[name] = fn; } });
  function select(id) {
    const tab = tabs.get(id);
    if (!tab) throw new Error("Closed");
    for (const other of tabs.values()) {
      if (other.windowId === tab.windowId) other.active = other.id === id;
    }
  }
  const chrome = {
    runtime: { id: "focusup", getURL: path => "chrome-extension://focusup/" + path },
    storage: { session: {
      get: async () => structuredClone(stored),
      set: async values => {
        const hook = beforeSave;
        beforeSave = undefined;
        if (hook) await hook();
        stored = structuredClone(values);
      },
    } },
    tabs: {
      get: async id => {
        if (!tabs.has(id)) throw new Error("Closed");
        return structuredClone(tabs.get(id));
      },
      update: async (id, values) => {
        if (activationFailures > 0) { activationFailures--; throw new Error("Tab strip busy"); }
        select(id);
        activated.push(id);
        events.activate({ tabId: id, windowId: tabs.get(id).windowId });
        return structuredClone(tabs.get(id));
      },
      onActivated: listener("activate"),
      onCreated: listener("create"),
      onRemoved: listener("remove"),
      onUpdated: listener("update"),
      onAttached: listener("attach"),
    },
    windows: {
      WINDOW_ID_NONE: -1,
      getLastFocused: async () => ({
        ...windows.get(focusedWindow),
        focused: focusedWindow !== -1,
      }),
      update: async (id, values) => {
        if (focusFailures > 0) { focusFailures--; throw new Error("Window busy"); }
        if (!windows.has(id)) throw new Error("Closed");
        focusedWindow = id;
        focused.push(id);
        events.focus?.(id);
      },
      onFocusChanged: listener("focus"),
    },
  };
  const context = vm.createContext({
    chrome, URL, Number, Date: { now: () => now },
    setTimeout: fn => { const id = ++nextTimer; timers.set(id, fn); return id; },
  });
  vm.runInContext(source.replace(/^export /gm, "") +
    "\nglobalThis.handleCountdownMessage = handleCountdownMessage;", context);
  async function drain() {
    for (let i = 0; i < 4; i++) await settle();
  }
  const sender = { id: "focusup", frameId: 0, tab: { id: 1 }, url: tabs.get(1).url };
  function send(values = {}, from = sender) {
    return new Promise(resolve => {
      const accepted = context.handleCountdownMessage({
        type: "focusup-countdown", token: "first", until: now + 10000, ...values,
      }, from, resolve);
      if (!accepted) resolve({ rejected: true });
    });
  }
  await drain();
  return {
    events, tabs, windows, activated, focused, timers, sender, send, drain,
    locks: () => structuredClone(stored.countdownTabs),
    setLocks: locks => { stored.countdownTabs = structuredClone(locks); },
    select,
    focus: id => { focusedWindow = id; events.focus?.(id); },
    advance: ms => { now += ms; },
    beforeSave: fn => { beforeSave = fn; },
    failActivations: n => { activationFailures = n; },
    failFocus: n => { focusFailures = n; },
    retry: async () => {
      const callbacks = [...timers.values()];
      timers.clear();
      for (const callback of callbacks) callback();
      await drain();
    },
  };
}

test("new tabs and repeated tab switches return to the countdown", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  for (let i = 0; i < 3; i++) {
    h.select(2);
    h.events.activate({ tabId: 2, windowId: 5 });
    await h.drain();
    assert.equal(h.tabs.get(1).active, true);
  }
  assert.deepEqual(h.activated, [1, 1, 1]);
});

test("a tab opened during lock registration cannot escape through stale active state", async () => {
  const h = await createHarness();
  h.beforeSave(() => {
    h.select(2);
    h.events.activate({ tabId: 2, windowId: 5 });
  });
  await h.send();
  await h.drain();
  assert.equal(h.tabs.get(1).active, true);
});

test("new-tab creation and late URL updates also enforce the countdown", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.select(2);
  h.events.create(structuredClone(h.tabs.get(2)));
  await h.drain();
  assert.equal(h.tabs.get(1).active, true);
  h.select(2);
  h.events.update(2, { url: "chrome://newtab/" }, structuredClone(h.tabs.get(2)));
  await h.drain();
  assert.equal(h.tabs.get(1).active, true);
});

test("switching browser windows focuses the blocking window as well as its tab", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.focus(6);
  await h.drain();
  assert.deepEqual(h.focused, [5]);
});

test("creating an active tab in a new window returns to the blocking window", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.focus(6);
  h.events.create(h.tabs.get(3));
  await h.drain();
  assert.deepEqual(h.focused, [5]);
});

test("temporary tab-strip failures retry without discarding the lock", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.failActivations(2);
  h.select(2);
  h.events.activate({ tabId: 2, windowId: 5 });
  h.events.create(h.tabs.get(2));
  await h.drain();
  assert.equal(h.locks().length, 1);
  assert.equal(h.timers.size, 1, "Retries are coalesced");
  await h.retry();
  assert.equal(h.tabs.get(1).active, true);
});

test("temporary window-focus failures retry", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.failFocus(1);
  h.focus(6);
  await h.drain();
  assert.equal(h.timers.size, 1);
  await h.retry();
  assert.deepEqual(h.focused, [5]);
});

test("expiry releases tabs and windows even if a retry is pending", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.failActivations(1);
  h.select(2);
  h.events.activate({ tabId: 2, windowId: 5 });
  await h.drain();
  h.advance(10000);
  await h.retry();
  h.focus(6);
  await h.drain();
  assert.equal(h.tabs.get(2).active, true);
  assert.deepEqual(h.focused, []);
});

test("heartbeats cannot extend the original countdown deadline", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.advance(5000);
  await h.send();
  await h.drain();
  assert.equal(h.locks()[0].until, 110000);
});

test("an old document cannot release a newer document's countdown", async () => {
  const h = await createHarness();
  await h.send();
  await h.send({ token: "second" });
  await h.send({ until: 0 });
  await h.drain();
  assert.equal(h.locks()[0].token, "second");
  await h.send({ token: "second", until: 0 });
  await h.drain();
  h.select(2);
  h.events.activate({ tabId: 2, windowId: 5 });
  await h.drain();
  assert.equal(h.locks().length, 0);
  assert.equal(h.tabs.get(2).active, true);
});

test("a website block page registers and returns just like a content-script overlay", async () => {
  const h = await createHarness();
  const url = "chrome-extension://focusup/blocked/blocked.html?domain=example.com&mode=focus";
  h.tabs.get(1).url = url;
  await h.send({ tabId: 1 }, { id: "focusup", url });
  await h.drain();
  h.select(2);
  h.events.create(h.tabs.get(2));
  await h.drain();
  assert.equal(h.tabs.get(1).active, true);
});

test("invalid, foreign, subframe, and non-finite countdown messages are rejected", async () => {
  const h = await createHarness();
  for (const from of [
    { ...h.sender, id: "other" },
    { ...h.sender, frameId: 2 },
    { ...h.sender, url: "https://example.com/" },
    { ...h.sender, url: "invalid url" },
    { ...h.sender, url: "http://www.youtube.com/" },
  ]) {
    assert.equal((await h.send({}, from)).rejected, true);
  }
  for (const values of [{ token: "" }, { until: Infinity }, { until: NaN }, { until: "110000" }]) {
    assert.equal((await h.send(values)).rejected, true);
  }
  assert.equal((await h.send({ tabId: 2 }, { id: "focusup", url: "chrome-extension://focusup/blocked/blocked.html" })).ok, false);
  assert.equal(h.locks().length, 0);
});

test("worker wake reconciles persisted locks without waiting for another activation", async () => {
  const h = await createHarness([{
    tabId: 2, windowId: 5, token: "persisted", origin: "null", until: 110000,
  }]);
  assert.equal(h.tabs.get(2).active, true);
});

test("closing a locked tab releases it without reopening the tab", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.tabs.delete(1);
  h.events.remove(1);
  await h.drain();
  assert.equal(h.locks().length, 0);
});

test("stale closed tabs are pruned and the next valid countdown is used", async () => {
  const h = await createHarness([
    { tabId: 90, windowId: 5, until: 105000 },
    { tabId: 91, windowId: 5, until: 106000 },
    { tabId: 2, windowId: 5, until: 110000 },
  ]);
  assert.deepEqual(h.locks().map(lock => lock.tabId), [2]);
  assert.equal(h.tabs.get(2).active, true);
});

test("moving the blocking tab to another window uses its current window", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.tabs.get(1).windowId = 6;
  h.select(1);
  h.events.attach(1, { newWindowId: 6 });
  await h.drain();
  assert.deepEqual(h.focused, [6]);
});

test("normal and incognito windows do not pull focus from each other", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.windows.get(6).incognito = true;
  h.tabs.get(3).incognito = true;
  h.focus(6);
  await h.drain();
  assert.deepEqual(h.focused, []);
});

test("switching to another app does not reactivate the browser", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.focus(-1);
  h.select(2);
  h.events.activate({ tabId: 2, windowId: 5 });
  await h.drain();
  assert.equal(h.tabs.get(2).active, true);
  assert.deepEqual(h.focused, []);
});

test("simultaneous countdowns consistently choose the earliest deadline", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  await h.send({ token: "other", until: 108000 }, {
    ...h.sender, tab: { id: 2 }, url: "https://www.instagram.com/reels/",
  });
  await h.drain();
  assert.equal(h.tabs.get(2).active, true);
  const count = h.activated.length;
  h.events.activate({ tabId: 2, windowId: 5 });
  await h.drain();
  assert.equal(h.activated.length, count, "Countdowns must not fight over focus");
});

test("loading and same-origin navigation retain locks; leaving the site releases them", async () => {
  const h = await createHarness();
  await h.send();
  await h.drain();
  h.events.update(1, { status: "loading" });
  h.events.update(1, { url: "https://www.youtube.com/" });
  await h.drain();
  assert.equal(h.locks().length, 1);
  h.events.update(1, { url: "https://example.com/" });
  await h.drain();
  assert.equal(h.locks().length, 0);
});
