import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("blocking countdown changes all three numbers and redirects only at zero", async () => {
  let now = 100_000;
  let interval;
  let redirects = 0;
  const nodes = new Map();
  const classes = new Set();
  const element = {
    removed: false,
    setAttribute() {},
    remove() { this.removed = true; },
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, {
        textContent: "", id: "",
        getBoundingClientRect: () => ({ top: 281 }),
        style: { values: new Map(), setProperty(name, value) { this.values.set(name, value); } },
      });
      return nodes.get(selector);
    },
  };
  const shapes = {
    10: [388.28125, 11.09375], 9: [388.28125, 133.125],
    8: [510.3125, 22.1875], 1: [388.28125, 0],
  };
  const context = vm.createContext({
    Date: { now: () => now },
    window: { innerHeight: 825, addEventListener() {} },
    getComputedStyle: () => ({ fontWeight: "700", fontSize: "710px", fontFamily: "Georgia", lineHeight: "568px" }),
    document: {
      addEventListener() {},
      createElement: tag => tag === "canvas" ? { getContext: () => ({
        measureText(value) {
          const [actualBoundingBoxAscent, actualBoundingBoxDescent] = shapes[value] || shapes[1];
          return { actualBoundingBoxAscent, actualBoundingBoxDescent,
            fontBoundingBoxAscent: 651, fontBoundingBoxDescent: 156 };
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
  context.FocusUpBlockScreen.show({
    id: "test-gate",
    kicker: "YOUTUBE / BLOCKED",
    heading: "Take a breath.",
    message: "This video is blocked.",
    mode: "focus",
    redirectText: "Heading back in {seconds} seconds",
    onFinish: () => { redirects++; },
  });

  const numbers = () => [
    nodes.get(".focusup-block-number").textContent,
    nodes.get(".focusup-block-ghost").textContent,
    nodes.get(".focusup-block-redirect").textContent.match(/\d+/)[0],
  ];
  assert.deepEqual(numbers(), ["10", "10", "10"]);
  const ghostOffset = () => nodes.get(".focusup-block-ghost").style.values.get("--focusup-ghost-offset");
  assert.equal(ghostOffset(), "106.25px");
  assert.equal(classes.has("focusup-block-active"), true);
  assert.doesNotMatch(element.innerHTML, /<button\b|<a\b/i);
  now += 1_001;
  interval();
  assert.deepEqual(numbers(), ["9", "9", "9"]);
  assert.equal(ghostOffset(), "14.7265625px");
  assert.equal(redirects, 0);
  now += 1_000;
  interval();
  assert.deepEqual(numbers(), ["8", "8", "8"]);
  assert.equal(ghostOffset(), "128.4375px");
  now += 7_000;
  interval();
  assert.deepEqual(numbers(), ["1", "1", "1"]);
  assert.equal(ghostOffset(), "114.5703125px");
  now += 999;
  interval();
  assert.deepEqual(numbers(), ["0", "0", "0"]);
  assert.equal(redirects, 1);
  assert.equal(element.removed, true);
  assert.equal(classes.has("focusup-block-active"), false);
  assert.equal(interval, null);
});

test("hidden blocking screens resync immediately with the original token and deadline", async () => {
  for (const protocol of ["https:", "chrome-extension:"]) {
    let now = 100000;
    let interval;
    const handlers = {};
    const sent = [];
    const nodes = new Map();
    const element = {
      setAttribute() {}, remove() {},
      querySelector(selector) {
        if (!nodes.has(selector)) nodes.set(selector, { textContent: "" });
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
      mode: "focus", redirectText: "Heading back in {seconds} seconds",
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
