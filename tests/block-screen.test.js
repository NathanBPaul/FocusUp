import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

async function setup() {
  let now = 100_000;
  let interval;
  const nodes = new Map();
  const classes = new Set();
  const element = {
    removed: false,
    style: { values: new Map(), setProperty(name, value) { this.values.set(name, value); } },
    setAttribute() {},
    remove() { this.removed = true; },
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, {
        textContent: "", attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        style: { values: new Map(), setProperty(name, value) { this.values.set(name, value); } },
      });
      return nodes.get(selector);
    },
  };
  const context = vm.createContext({
    Date: { now: () => now },
    window: { addEventListener() {} },
    getComputedStyle: () => ({ fontWeight: "700", fontSize: "100px", fontFamily: "Georgia" }),
    document: {
      addEventListener() {},
      createElement: tag => tag === "canvas" ? { getContext: () => ({
        measureText(value) {
          const [ascent, descent] = { 8: [80, 0], 9: [60, 20], 6: [78, 0] }[value] || [70, 0];
          return { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent,
            fontBoundingBoxAscent: 90, fontBoundingBoxDescent: 20 };
        },
      }) } : element,
      documentElement: { append() {}, classList: {
        add: name => classes.add(name),
        toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
      } },
    },
    setInterval: fn => { interval = fn; return 1; },
    clearInterval: () => { interval = null; },
  });
  vm.runInContext(await readFile(new URL("../src/adapters/block-screen.js", import.meta.url), "utf8"), context);
  return { api: context.FocusUpBlockScreen, nodes, classes, element,
    advance(ms) { now += ms; interval?.(); } };
}

test("board countdown updates its accessible number, preserves its deadline and redirects at zero", async () => {
  const state = await setup();
  let redirects = 0;
  const options = { id: "test-gate", kicker: "YOUTUBE / BLOCKED", heading: "Take a breath.",
    message: "This video is blocked.", mode: "focus", onFinish: () => { redirects++; } };
  state.api.show(options);
  const number = state.nodes.get(".focusup-block-number");
  assert.equal(number.textContent, "10");
  assert.equal(number.attributes["aria-label"], "10 seconds remaining");
  const progress = () => state.nodes.get(".focusup-block-progress").style.values.get("--focusup-progress");
  assert.equal(progress(), 1);
  assert.equal(state.classes.has("focusup-block-active"), true);
  assert.match(state.element.innerHTML, /Heading back in/);
  assert.match(state.element.innerHTML, /Let’s go back to what matters\./);
  assert.doesNotMatch(state.element.innerHTML, /<button\b|<a\b|focusup-block-ghost|focusup-block-redirect|Automatic redirect/i);
  state.advance(1001);
  assert.equal(number.textContent, "9");
  const offset = () => number.style.values.get("--focusup-number-offset");
  assert.equal(offset(), "-0.15em");
  assert.equal(progress(), 0.8999);
  state.api.show(options);
  assert.equal(progress(), 0.8999, "Refreshing the message must not restart the progress");
  state.advance(1000);
  assert.equal(number.textContent, "8");
  assert.equal(offset(), "0.05em");
  state.advance(2000);
  assert.equal(number.textContent, "6");
  assert.equal(offset(), "0.04em");
  state.advance(4999);
  assert.equal(number.textContent, "1");
  assert.equal(redirects, 0);
  state.advance(1000);
  assert.equal(number.textContent, "0");
  assert.equal(redirects, 1);
  assert.equal(state.element.removed, true);
  assert.equal(state.classes.has("focusup-block-active"), false);
  assert.equal(progress(), 0);
  state.advance(1000);
  assert.equal(redirects, 1);
});

test("a resumed block starts the bar at its remaining fraction and removal releases it", async () => {
  const state = await setup();
  state.api.show({ id: "resumed", until: 104000, heading: "Pause.", mode: "personal" });
  assert.equal(state.nodes.get(".focusup-block-number").textContent, "4");
  assert.equal(state.element.style.values.get("--focusup-rings-delay"), "-6000ms");
  assert.equal(state.nodes.get(".focusup-block-mode").textContent, "Personal Mode");
  assert.equal(state.nodes.get(".focusup-block-progress").style.values.get("--focusup-progress"), 0.4);
  state.api.remove("resumed");
  assert.equal(state.element.removed, true);
  assert.equal(state.classes.has("focusup-block-active"), false);
});

test("hidden blocking screens resync immediately with the original token and deadline", async () => {
  for (const protocol of ["https:", "chrome-extension:"]) {
    let now = 100000;
    let interval;
    const handlers = {};
    const sent = [];
    const nodes = new Map();
    const element = {
      setAttribute() {}, remove() {}, style: { setProperty() {} },
      querySelector(selector) {
        if (!nodes.has(selector)) nodes.set(selector, { textContent: "", setAttribute() {}, style: { setProperty() {} } });
        return nodes.get(selector);
      },
    };
    const context = vm.createContext({
      Date: { now: () => now },
      crypto: { randomUUID: () => "document-token" },
      location: { protocol },
      window: {
        addEventListener: (name, fn) => { handlers[name] = fn; },
      },
      document: {
        addEventListener: (name, fn) => { handlers[name] = fn; },
        createElement: tag => tag === "canvas" ? { getContext: () => null } : element,
        documentElement: { append() {}, classList: { add() {}, toggle() {} } },
      },
      setInterval: fn => { interval = fn; return 1; },
      clearInterval() {},
      chrome: {
        runtime: {
          id: "focusup",
          sendMessage: message => { sent.push(message); return Promise.resolve({ ok: true }); },
        },
        tabs: { getCurrent: callback => callback({ id: 17 }) },
      },
    });
    vm.runInContext(await readFile(new URL("../src/adapters/block-screen.js", import.meta.url), "utf8"), context);
    context.FocusUpBlockScreen.show({
      id: "gate", kicker: "BLOCKED", heading: "Take a breath.", message: "Paused.",
      mode: "focus",
    });
    const before = sent.length;
    now += 500;
    handlers.visibilitychange();
    handlers.blur();
    assert.equal(sent.length, before + 2);
    assert.equal(sent.at(-1).until, 110000, "Hiding the page must not restart its countdown");
    assert.equal(sent.at(-1).token, "document-token");
    assert.equal(sent.at(-1).tabId, protocol === "chrome-extension:" ? 17 : undefined);
    now = 110000;
    interval();
    assert.equal(sent.at(-1).until, 0, "Completing the countdown releases the tab");
  }
});
