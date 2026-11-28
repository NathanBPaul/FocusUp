import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

async function guard(platform, config, path, session = new Map()) {
  const handlers = {}, redirects = [], tasks = [], classes = new Set(), elements = new Map(), screens = new Map();
  const element = () => ({ setAttribute() {}, append() {}, remove() { elements.delete(this.id); } });
  const location = { pathname: path, search: "", origin: `https://www.${platform}.com`,
    assign: url => redirects.push(url), replace: url => redirects.push(url) };
  const context = vm.createContext({ location, URL, Date, console, Node: class {}, Element: class {},
    sessionStorage: { getItem: key => session.get(key), setItem: (key, value) => session.set(key, value), removeItem: key => session.delete(key) },
    document: { documentElement: { classList: { toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); } }, append(node) { elements.set(node.id, node); } },
      createElement: element,
      querySelectorAll: () => [], getElementById: id => elements.get(id),
      addEventListener: (type, fn) => (handlers[type] ||= []).push(fn) },
    window: { addEventListener() {} }, history: { pushState() {}, replaceState() {} },
    MutationObserver: class { observe() {} },
    FocusUpBlockScreen: {
      show(options) { screens.set(options.id, options); },
      remove(id) { screens.delete(id); },
    },
    setInterval() {}, clearInterval() {}, setTimeout: fn => tasks.push(fn), clearTimeout() {}, queueMicrotask: fn => tasks.push(fn),
    chrome: { storage: { local: { get: async () => ({ activeProfileId: "focus", [platform]: { focus: config } }) }, onChanged: { addListener() {} } } },
  });
  vm.runInContext(await readFile(new URL(`../src/adapters/${platform}-scroll-guard.js`, import.meta.url), "utf8"), context);
  if (platform === "youtube") context.FocusUpShortsGuard.apply(config.shorts, "focus");
  await new Promise(resolve => setImmediate(resolve));
  return { session, redirects, classes, screens, finish(id) {
    const screen = screens.get(id);
    screens.delete(id);
    screen?.onFinish();
  }, send(type, values) {
    const event = { preventDefault() { this.prevented = true; }, stopImmediatePropagation() {}, ...values };
    for (const fn of handlers[type] || []) fn(event);
    return event;
  } };
}

test("YouTube first mode intercepts advancing before navigation and persists a ten-second cooldown", async () => {
  for (const [type, values] of [["wheel", { deltaY: 1 }], ["keydown", { key: "ArrowDown" }]]) {
    const page = await guard("youtube", { shorts: "first" }, "/shorts/one");
    assert.equal(page.send(type, values).prevented, true);
    assert.deepEqual(page.redirects, []);
    assert.equal(page.screens.has("focusup-shorts-cooldown"), true);
    const remaining = Number([...page.session.values()][0]) - Date.now();
    assert.ok(remaining > 9000 && remaining <= 10000);
    page.finish("focusup-shorts-cooldown");
    assert.deepEqual(page.redirects, ["https://www.youtube.com/"]);
  }
});

test("YouTube allow mode leaves scrolling alone; block mode redirects direct Shorts", async () => {
  const allowed = await guard("youtube", { shorts: "allow" }, "/shorts/one");
  assert.equal(allowed.send("wheel", { deltaY: 1 }).prevented, undefined);
  assert.deepEqual(allowed.redirects, []);
  const blocked = await guard("youtube", { shorts: "block" }, "/shorts/one");
  assert.equal(blocked.redirects.length, 0);
  assert.equal(blocked.screens.has("focusup-shorts-cooldown"), true);
  blocked.finish("focusup-shorts-cooldown");
  assert.equal(blocked.redirects.length, 1);
});

test("Instagram single-Reel mode redirects a Reels-tab advance and block mode catches direct Reels", async () => {
  const limited = await guard("instagram", { reels: "limit", reelLimit: 1 }, "/reels/");
  assert.equal(limited.send("wheel", { deltaY: 1 }).prevented, true);
  assert.deepEqual(limited.redirects, []);
  assert.equal(limited.screens.has("focusup-reels-block-overlay"), true);
  limited.finish("focusup-reels-block-overlay");
  assert.deepEqual(limited.redirects, ["/"]);
  const blocked = await guard("instagram", { reels: "block" }, "/someone/reel/one/");
  assert.deepEqual(blocked.redirects, []);
  assert.equal(blocked.screens.has("focusup-reels-block-overlay"), true);
  blocked.finish("focusup-reels-block-overlay");
  assert.deepEqual(blocked.redirects, ["/"]);
});

test("Instagram larger limits retain FocusUp's existing allowance and DMs stay scrollable", async () => {
  const larger = await guard("instagram", { reels: "limit", reelLimit: 3 }, "/reels/one/");
  assert.equal(larger.send("wheel", { deltaY: 1 }).prevented, undefined);
  const dm = await guard("instagram", { reels: "limit", reelLimit: 1 }, "/direct/inbox/");
  assert.equal(dm.send("wheel", { deltaY: 1 }).prevented, undefined);
});

 test("Shorts sidebar hiding follows both guarded modes and restores in allow mode", async () => {
  for (const shorts of ["first", "block", "allow"]) {
    const page = await guard("youtube", { shorts }, "/");
    assert.equal(page.classes.has("focusup-short-hide-entry"), shorts !== "allow");
  }
});

test("Both platforms keep the countdown screen through a full Home navigation", async () => {
  for (const platform of ["youtube", "instagram"]) {
    const config = platform === "youtube" ? { shorts: "first" } : { reels: "limit", reelLimit: 1 };
    const page = await guard(platform, config, platform === "youtube" ? "/shorts/one" : "/reels/");
    page.send("wheel", { deltaY: 1 });
    const next = await guard(platform, config, "/", page.session);
    const id = platform === "youtube" ? "focusup-shorts-cooldown" : "focusup-reels-block-overlay";
    assert.equal(next.screens.has(id), true);
    assert.equal(next.send("wheel", { deltaY: 1 }).prevented, true);
  }
});

test("YouTube first mode catches swipes and next-button clicks while preserving typing", async () => {
  const swipe = await guard("youtube", { shorts: "first" }, "/shorts/one");
  swipe.send("touchstart", { touches: [{clientX: 200, clientY: 300}] });
  assert.equal(swipe.send("touchend", { changedTouches: [{clientX: 205, clientY: 200}] }).prevented, true);
  assert.equal(swipe.screens.has("focusup-shorts-cooldown"), true);
  const button = await guard("youtube", { shorts: "first" }, "/shorts/one");
  assert.equal(button.send("click", {target: {closest: () => ({})}}).prevented, true);
  assert.equal(button.screens.has("focusup-shorts-cooldown"), true);
  const typing = await guard("youtube", { shorts: "first" }, "/shorts/one");
  assert.equal(typing.send("keydown", {key: "ArrowDown", target: {closest: () => ({})}}).prevented, undefined);
  assert.equal(typing.redirects.length, 0);
});
