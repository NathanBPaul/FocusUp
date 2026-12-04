import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeDomain, buildDynamicRules } from "../src/core/rules.js";
test("normalize URLs, case, trailing dots and internationalized domains", () => {
  assert.equal(normalizeDomain(" HTTPS://Example.COM./path?q=1 "), "example.com");
  assert.equal(normalizeDomain("news.example.com/path"), "news.example.com");
  assert.equal(normalizeDomain("bücher.de"), "xn--bcher-kva.de");
  for (const input of [
    "",
    "localhost",
    "*.example.com",
    "ftp://example.com",
    "https://a:b@example.com",
    "bad domain.com",
    "https://-bad.com",
  ]) {
    assert.throws(() => normalizeDomain(input));
  }
});

test("domain redirect rules target top-level visits to the selected website", () => {
  const generated = buildDynamicRules(["example.com"], "focus", "chrome-extension://test/");
  assert.deepEqual(generated[0].condition, {
    requestDomains: ["example.com"],
    resourceTypes: ["main_frame"],
  });
  assert.match(generated[0].action.redirect.url, /mode=focus&domain=example.com$/);
});

let stored = { activeProfileId: "focus" }; // v0.1 migration
let dynamicRules = [];
let failRules = false;
let failStorage = false;
let ruleUpdateCalls = 0;
const listeners = {};
const ignoredEvent = { addListener() {} };
globalThis.chrome = {
  tabs: {
    onActivated: ignoredEvent, onCreated: ignoredEvent, onAttached: ignoredEvent,
    onRemoved: ignoredEvent, onUpdated: ignoredEvent,
  },
  windows: { onFocusChanged: ignoredEvent },
  runtime: {
    id: "test",
    getURL: (path) => "chrome-extension://test/" + path,
    onMessage: { addListener: (fn) => (listeners.message = fn) },
    onInstalled: { addListener: (fn) => (listeners.install = fn) },
    onStartup: { addListener: (fn) => (listeners.startup = fn) },
  },
  storage: {
    session: { get: async () => ({}), set: async () => {} },
    local: {
      get: async () => structuredClone(stored),
      set: async (values) => {
        if (failStorage) {
          throw new Error("Storage failure");
        }
        const changes = {};
        for (const [key, value] of Object.entries(values)) {
          if (JSON.stringify(stored[key]) !== JSON.stringify(value)) {
            changes[key] = { oldValue: structuredClone(stored[key]), newValue: structuredClone(value) };
          }
        }
        Object.assign(stored, structuredClone(values));
        if (Object.keys(changes).length) listeners.change(changes, "local");
      },
    },
    onChanged: { addListener: (fn) => (listeners.change = fn) },
  },
  declarativeNetRequest: {
    getDynamicRules: async () => structuredClone(dynamicRules),
    updateDynamicRules: async ({ addRules }) => {
      ruleUpdateCalls++;
      if (failRules) {
        throw new Error("DNR failure");
      }
      dynamicRules = structuredClone(addRules);
    },
  },
};
await import("../src/background.js");
const send = (action, values = {}) =>
  new Promise((resolve) =>
    listeners.message({ type: "focusup-settings", action, ...values }, { id: "test" }, resolve),
  );
test("worker migrates settings, isolates profiles, persists, reconciles, and handles failures", async () => {
  let result = await send("get");
  assert.equal(result.settings.activeProfileId, "focus");
  assert.deepEqual(result.settings.blockedDomains, { focus: [], personal: [] });
  assert.equal(
    (await send("add", { profileId: "focus", domain: "https://Example.com/a" })).ok,
    true,
  );
  assert.deepEqual(stored.blockedDomains.focus, ["example.com"]);
  assert.equal(dynamicRules.length, 1);
  assert.equal((await send("add", { profileId: "focus", domain: "example.com" })).ok, false);
  await send("add", { profileId: "personal", domain: "other.com" });
  assert.deepEqual(dynamicRules[0].condition.requestDomains, ["example.com"]);
  await send("mode", { profileId: "personal" });
  assert.deepEqual(dynamicRules[0].condition.requestDomains, ["other.com"]);
  assert.match(dynamicRules[0].action.redirect.url, /mode=personal/);
  await Promise.all([
    send("mode", { profileId: "focus" }),
    send("mode", { profileId: "personal" }),
  ]);
  assert.equal(stored.activeProfileId, "personal");
  failRules = true;
  assert.equal((await send("mode", { profileId: "focus" })).ok, false);
  assert.equal(stored.activeProfileId, "personal");
  failRules = false;
  failStorage = true;
  assert.equal((await send("mode", { profileId: "focus" })).ok, false);
  assert.deepEqual(dynamicRules[0].condition.requestDomains, ["other.com"]);
  failStorage = false;
  dynamicRules = [];
  listeners.startup();
  await send("get");
  assert.deepEqual(dynamicRules[0].condition.requestDomains, ["other.com"]);
  await send("remove", { profileId: "personal", domain: "other.com" });
  assert.deepEqual(dynamicRules, []);
  assert.equal((await send("mode", { profileId: "invalid" })).ok, false);
  assert.equal((await send("add", { profileId: "focus", domain: "*.bad.com" })).ok, false);
  await send("youtube", {
    profileId: "focus",
    config: { shorts: "block", allowedChannels: ["@Study"] },
  });
  const saved = (await send("get")).settings;
  assert.equal(saved.youtube.focus.shorts, "block");
  assert.deepEqual(saved.youtube.focus.allowedChannels, ["@study"]);
  assert.equal(saved.youtube.personal.shorts, "allow");
  assert.equal(
    (await send("youtube", { profileId: "focus", config: { blockedChannels: ["bad name"] } })).ok,
    false,
  );
  assert.equal((await send("get")).settings.youtube.focus.shorts, "block");
  assert.equal((await send("get")).settings.instagram.focus.reels, "allow");
  assert.equal(
    (
      await send("instagram", {
        profileId: "focus",
        config: { reels: "limit", reelLimit: 2 },
      })
    ).ok,
    true,
  );
  const instagram = (await send("get")).settings.instagram;
  assert.equal(instagram.focus.reelLimit, 2);
  assert.equal(Object.hasOwn(instagram.focus, "allowedAccounts"), false);
  assert.equal(instagram.personal.reels, "allow");
  assert.equal(
    (await send("instagram", { profileId: "focus", config: { reelLimit: 0 } })).ok,
    false,
  );
  assert.equal((await send("get")).settings.instagram.focus.reelLimit, 2);
  assert.equal((await send("get")).settings.youtube.focus.shorts, "block");
  stored.blockedDomains.focus = Array.from({ length: 500 }, (_, i) => `d${i}.example.com`);
  assert.equal((await send("add", { profileId: "focus", domain: "overflow.com" })).ok, false);
});

test("old website exceptions no longer bypass blocked domains", async () => {
  stored = {
    activeProfileId: "focus",
    blockedDomains: { focus: ["example.com"] },
    allowedDomains: { focus: ["example.com", "youtube.com", "instagram.com"] },
  };
  dynamicRules = [{ id: 501, priority: 2, action: { type: "allow" } }];
  listeners.startup();
  const result = await send("get");
  assert.equal(Object.hasOwn(result.settings, "allowedDomains"), false);
  assert.equal(dynamicRules.length, 1);
  assert.equal(dynamicRules[0].action.type, "redirect");
  assert.deepEqual(dynamicRules[0].condition.requestDomains, ["example.com"]);
  for (const action of ["allowAdd", "allowRemove"]) {
    assert.equal((await send(action, { profileId: "focus", domain: "example.com" })).ok, false);
  }
  assert.deepEqual((await send("get")).settings.blockedDomains.focus, ["example.com"]);
});

test("retired presets cannot change existing mode settings", async () => {
  stored = {
    activeProfileId: "focus",
    blockedDomains: { focus: ["example.com"], personal: ["other.com"] },
    allowedDomains: { focus: ["learn.example.com"] },
    youtube: { focus: { shorts: "block" } },
    instagram: { focus: { hideFeed: true } },
    customPresets: [{ id: "custom-old", config: { blockedDomains: ["replacement.com"] } }],
    presetUndo: { focus: { before: {}, after: {} } },
  };
  const before = (await send("get")).settings;
  assert.equal(Object.hasOwn(before, "customPresets"), false);
  assert.equal(Object.hasOwn(before, "presetUndo"), false);
  assert.deepEqual(before.blockedDomains.focus, ["example.com"]);
  assert.equal(Object.hasOwn(before, "allowedDomains"), false);
  assert.equal(before.youtube.focus.shorts, "block");
  assert.equal(before.instagram.focus.hideFeed, true);
  for (const action of ["presetPreview", "presetApply", "presetUndo", "presetSave", "presetDuplicate", "presetUpdate", "presetRename", "presetDelete"]) {
    assert.equal((await send(action, { profileId: "focus", presetId: "custom-old" })).ok, false);
  }
  assert.deepEqual((await send("get")).settings, before);
});

test("stored website lists keep valid entries and their order during cleanup", async () => {
  stored = {
    activeProfileId: "focus",
    blockedDomains: {
      focus: ["https://EXAMPLE.com/path", "bad domain", "example.com", "other.com"],
      personal: "not a list",
    },
    allowedDomains: { focus: ["learn.example.com", "LEARN.EXAMPLE.COM", null] },
  };
  const settings = (await send("get")).settings;
  assert.deepEqual(settings.blockedDomains.focus, ["example.com", "other.com"]);
  assert.deepEqual(settings.blockedDomains.personal, []);
  assert.equal(Object.hasOwn(settings, "allowedDomains"), false);
  assert.equal(settings.activeProfileId, "focus");
});

test("invalid saved channel entries do not reset restrictions or break website rule startup", async () => {
  stored = {
    activeProfileId: "focus",
    blockedDomains: { focus: ["example.com"] },
    youtube: { focus: {
      shorts: "block", strictChannels: true, hideHome: true,
      allowedChannels: ["@MustardChannel", "not a handle", "https://www.youtube.com/@MustardLongHaul/videos"],
      blockedChannels: [null, "@Other"],
    } },
  };
  listeners.startup();
  const result = await send("get");
  assert.equal(result.ok, true);
  assert.equal(result.settings.youtube.focus.shorts, "block");
  assert.equal(result.settings.youtube.focus.strictChannels, true);
  assert.equal(result.settings.youtube.focus.hideHome, true);
  assert.deepEqual(result.settings.youtube.focus.allowedChannels, ["@mustardchannel", "@mustardlonghaul"]);
  assert.deepEqual(result.settings.youtube.focus.blockedChannels, ["@other"]);
  assert.deepEqual(dynamicRules[0].condition.requestDomains, ["example.com"]);
});

test("settings validation reaches the user without a worker error; real sync failures are logged", async () => {
  stored = {
    activeProfileId: "focus",
    blockedDomains: { focus: ["example.com"], personal: [] },
    youtube: { focus: { shorts: "block" } },
  };
  const originalError = console.error;
  const errors = [];
  console.error = (...values) => errors.push(values);
  try {
    const result = await send("youtube", { profileId: "focus", config: { allowedChannels: ["display name"] } });
    assert.equal(result.ok, false);
    assert.match(result.error, /@handle/);
    assert.deepEqual(errors, []);
    const emptyAllowlist = await send("youtube", {
      profileId: "focus",
      config: { strictChannels: true, allowedChannels: [] },
    });
    assert.equal(emptyAllowlist.ok, false);
    assert.match(emptyAllowlist.error, /at least one valid approved channel/);
    assert.equal((await send("get")).settings.youtube.focus.strictChannels, false);
    assert.equal((await send("get")).settings.youtube.focus.shorts, "block");
    const previousErrors = errors.length;
    const previousRuleUpdates = ruleUpdateCalls;
    failRules = true;
    const youtubeSave = await send("youtube", {
      profileId: "focus",
      config: { strictChannels: true, allowedChannels: ["@MustardChannel"] },
    });
    assert.equal(youtubeSave.ok, true, "YouTube settings do not depend on website-rule updates");
    assert.deepEqual((await send("get")).settings.youtube.focus.allowedChannels, ["@mustardchannel"]);
    assert.equal(ruleUpdateCalls, previousRuleUpdates, "reading or saving YouTube settings does not sync website rules");
    assert.equal((await send("mode", { profileId: "focus" })).ok, false);
    assert.equal(ruleUpdateCalls, previousRuleUpdates + 1, "website-rule changes still attempt a rules update");
    assert.ok(errors.length >= previousErrors + 1, "website-rule failures are logged");
    assert.ok(errors.some((entry) => /DNR failure/.test(entry[1]?.message || "")));
  } finally {
    failRules = false;
    console.error = originalError;
  }
});

 test("older Reel limits migrate to ten without losing restrictions", async () => {
  stored.instagram = { focus: { reels: "limit", reelLimit: 20, blockExplore: true, hideFeed: true } };
  const result = await send("get");
  assert.deepEqual(result.settings.instagram.focus, { reels: "limit", reelLimit: 10, blockExplore: true, hideFeed: true });
  assert.equal((await send("instagram", { profileId: "focus", config: { reels: "limit", reelLimit: 11 } })).ok, false);
});
