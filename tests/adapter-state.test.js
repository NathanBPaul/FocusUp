import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("YouTube ignores stale settings reads after rapid mode changes", async () => {
  const classes = new Set(),
    requests = [],
    tasks = [];
  let onChanged;
  const context = vm.createContext({
    console,
    URLSearchParams,
    location: { pathname: "/watch", search: "?v=test", hostname: "www.youtube.com" },
    document: {
      documentElement: {
        classList: {
          add: (...names) => names.forEach((name) => classes.add(name)),
          remove: (...names) => names.forEach((name) => classes.delete(name)),
          toggle: (name, enabled) => (enabled ? classes.add(name) : classes.delete(name)),
        },
      },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    window: { addEventListener: () => {} },
    MutationObserver: class {
      observe() {}
    },
    setInterval: () => {},
    setTimeout: (fn) => tasks.push(fn),
    chrome: {
      storage: {
        local: { get: () => new Promise((resolve) => requests.push(resolve)) },
        onChanged: {
          addListener: (fn) => {
            onChanged = fn;
          },
        },
      },
    },
  });
  for (const name of ["youtube"]) {
    vm.runInContext(
      await readFile(new URL(`../src/core/${name}.js`, import.meta.url), "utf8"),
      context,
    );
  }
  context.FocusUpShortsGuard = { apply() {} };
  context.FocusUpBlockScreen = { show() {}, remove() {} };
  vm.runInContext(
    await readFile(new URL("../src/adapters/youtube.js", import.meta.url), "utf8"),
    context,
  );
  onChanged({ youtube: {} }, "local");
  onChanged({ activeProfileId: {} }, "local");
  const latest = {
    activeProfileId: "focus",
    youtube: { focus: { hideRelated: true } },
    allowedDomains: { focus: ["youtube.com"] },
  };
  requests[2](latest);
  await new Promise((resolve) => setImmediate(resolve));
  while (tasks.length) {
    tasks.shift()();
  }
  assert.equal(classes.has("focusup-related"), true);
  requests[0]({ activeProfileId: "personal", youtube: { personal: { hideRelated: false } } });
  requests[1]({ activeProfileId: "focus", youtube: { focus: { hideRelated: false } } });
  await new Promise((resolve) => setImmediate(resolve));
  while (tasks.length) {
    tasks.shift()();
  }
  assert.equal(classes.has("focusup-related"), true);
});

test("a completed video block cannot restart while the Home navigation is still pending", async () => {
  const classes = new Set(), tasks = [], screens = new Map(), redirects = [];
  let interval, onPlay;
  const location = { pathname: "/watch", search: "?v=blocked", origin: "https://www.youtube.com", replace: url => redirects.push(url) };
  const media = { paused: false, pause() { this.paused = true; } };
  let shows = 0;
  const context = vm.createContext({
    console, URLSearchParams, location, Date,
    document: {
      documentElement: { classList: {
        toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
        contains: name => classes.has(name),
      } },
      querySelector: () => null,
      querySelectorAll: selector => selector === "video,audio" ? [media] : [],
      getElementById: () => null,
      addEventListener: (name, fn) => { if (name === "play") onPlay = fn; },
    },
    window: { addEventListener() {} }, MutationObserver: class { observe() {} },
    setTimeout: fn => tasks.push(fn), setInterval: fn => { interval = fn; },
    chrome: { storage: { local: { get: async () => ({activeProfileId:"focus", youtube:{focus:{allowVideos:false}}}) }, onChanged:{addListener(){}} } },
    FocusUpShortsGuard: { apply() {} },
    FocusUpBlockScreen: { show(options) { shows++; screens.set(options.id, options); }, remove: id => screens.delete(id) },
  });
  for (const path of ["../src/core/youtube.js", "../src/adapters/youtube.js"]) {
    vm.runInContext(await readFile(new URL(path, import.meta.url), "utf8"), context);
  }
  await new Promise(resolve => setImmediate(resolve));
  while (tasks.length) tasks.shift()();
  const completed = screens.get("focusup-gate");
  assert.ok(completed);
  screens.delete("focusup-gate");
  completed.onFinish();
  assert.deepEqual(redirects, ["https://www.youtube.com/"]);
  const before = shows;
  for (let i = 0; i < 4; i++) {
    interval();
    while (tasks.length) tasks.shift()();
  }
  assert.equal(shows, before, "no new countdown while the old blocked URL is still loaded");
  assert.equal(screens.size, 0);
  media.paused = false;
  onPlay();
  assert.equal(media.paused, true, "outgoing blocked playback stays paused without trapping tabs");
  location.pathname = "/";
  location.search = "";
  interval();
  while (tasks.length) tasks.shift()();
  assert.equal(classes.has("focusup-gated"), false);
  location.pathname = "/watch";
  location.search = "?v=another";
  interval();
  while (tasks.length) tasks.shift()();
  assert.ok(screens.has("focusup-gate"), "another restricted video still gets its own countdown");
});
