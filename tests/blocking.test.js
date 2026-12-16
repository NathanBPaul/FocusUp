import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeDomain, buildDynamicRules, findBlockedDomain } from "../src/core/rules.js";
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

test("visible-tab fallback matches only HTTP(S) domains and their subdomains", () => {
  const domains = ["example.com", "news.example.org"];
  assert.equal(findBlockedDomain("https://www.example.com./watch", domains), "example.com");
  assert.equal(findBlockedDomain("http://news.example.org:8080/", domains), "news.example.org");
  for (const url of ["https://fakeexample.com", "https://example.com.net", "https://example.org", "ftp://example.com", "about:blank", undefined]) {
    assert.equal(findBlockedDomain(url, domains), undefined);
  }
});

let stored = { activeProfileId: "focus" }; // v0.1 migration
let dynamicRules = [];
let failRules = false;
let failStorage = false;
let ruleUpdateCalls = 0;
let visibleTab;
const tabUpdates = [];
const listeners = {};
const ignoredEvent = { addListener() {} };
globalThis.chrome = {
  tabs: {
    onActivated: { addListener: (fn) => (listeners.tabActivated = fn) },
    onCreated: ignoredEvent, onAttached: ignoredEvent,
    onRemoved: ignoredEvent, onUpdated: { addListener: (fn) => (listeners.tabUpdated = fn) },
    query: async () => visibleTab ? [visibleTab] : [],
    update: async (id, options) => tabUpdates.push({ id, ...options }),
  },
  windows: {
    WINDOW_ID_NONE: -1,
    onFocusChanged: { addListener: (fn) => (listeners.windowFocused = fn) },
  },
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

test("visible-tab fallback waits for navigation away and checks the current tab and mode", async () => {
  const profileId = "personal";
  const domain = "blocked.example";
  await send("add", { profileId, domain });
  await send("mode", { profileId });
  const blockedTab = { id: 3, active: true, url: `https://${domain}/` };
  try {
    visibleTab = { ...blockedTab, pendingUrl: "https://allowed.example/" };
    listeners.tabUpdated(3, { url: blockedTab.url }, blockedTab);
    await send("get");
    assert.deepEqual(tabUpdates, []);

    visibleTab = { ...blockedTab, id: 4 };
    listeners.tabUpdated(3, { status: "complete" }, blockedTab);
    await send("get");
    assert.deepEqual(tabUpdates, []);

    visibleTab = blockedTab;
    listeners.tabUpdated(3, { status: "complete" }, blockedTab);
    await send("get");
    assert.deepEqual(tabUpdates, [{
      id: 3,
      url: `chrome-extension://test/blocked/blocked.html?mode=personal&domain=${domain}`,
    }]);
  } finally {
    visibleTab = undefined;
    await send("remove", { profileId, domain });
    await send("mode", { profileId: "focus" });
  }
});
test("worker migrates settings, isolates profiles, persists, reconciles, and handles failures", async () => {
  let result = await send("get");
  assert.equal(result.settings.activeProfileId, "focus");
  assert.deepEqual(result.settings.blockedDomains.focus, []);
  assert.deepEqual(result.settings.blockedDomains.personal, []);
  assert.ok(result.settings.blockedDomains.study.includes("poki.com"));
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

const auditDomain = "selected.example";
const auditTab = { id: 20, active: true, url: `https://${auditDomain}/watch` };
const auditRedirect = { id: 20, url: `chrome-extension://test/blocked/blocked.html?mode=personal&domain=${auditDomain}` };

async function resetWebsiteState({ activeProfileId = "personal", focus = [], personal = [] } = {}) {
  visibleTab = undefined;
  stored = { activeProfileId, blockedDomains: { focus, personal } };
  listeners.startup();
  await send("get");
  tabUpdates.length = 0;
}

const tabScenarios = [
  ["same-URL reload finishing", { status: "complete" }, auditTab, auditTab, true],
  ["in-page history navigation changing the URL", { url: auditTab.url }, auditTab, auditTab, true],
  ["a loading notification with no URL change", { status: "loading" }, auditTab, auditTab, false],
  ["a title-only update", { title: "Page title" }, auditTab, auditTab, false],
  ["a completed update for a background tab", { status: "complete" }, { ...auditTab, active: false }, auditTab, false],
  ["the browser reports a different active tab by the time the check runs", { status: "complete" }, auditTab, { ...auditTab, id: 21 }, false],
  ["a pending navigation away from the blocked site", { url: auditTab.url }, auditTab, { ...auditTab, pendingUrl: "https://available.example/" }, false],
  ["the reload's pending URL equals the committed blocked URL", { status: "complete" }, auditTab, { ...auditTab, pendingUrl: auditTab.url }, true],
  ["the tab closes before the check runs", { status: "complete" }, auditTab, undefined, false],
  ["a stale blocked URL event after the tab has navigated to an allowed site", { url: auditTab.url }, auditTab, { ...auditTab, url: "https://available.example/" }, false],
  ["the countdown page's own completed navigation", { status: "complete" }, auditTab, { ...auditTab, url: auditRedirect.url }, false],
  ["a tab without readable URL access", { status: "complete" }, auditTab, { id: auditTab.id, active: true }, false],
];

for (const [name, change, eventTab, currentTab, redirects] of tabScenarios) {
  test(`website enforcement handles ${name}`, async () => {
    await resetWebsiteState({ personal: [auditDomain] });
    visibleTab = currentTab;
    listeners.tabUpdated(auditTab.id, change, eventTab);
    await send("get");
    assert.deepEqual(tabUpdates, redirects ? [auditRedirect] : []);
  });
}

test("website enforcement checks a previously open tab when selected", async () => {
  await resetWebsiteState({ personal: [auditDomain] });
  visibleTab = auditTab;
  listeners.tabActivated({ tabId: auditTab.id });
  await send("get");
  assert.deepEqual(tabUpdates, [auditRedirect]);
});

test("website enforcement checks the visible tab when its window becomes focused", async () => {
  await resetWebsiteState({ personal: [auditDomain] });
  visibleTab = auditTab;
  listeners.windowFocused(4);
  await send("get");
  assert.deepEqual(tabUpdates, [auditRedirect]);
});

test("website enforcement does not redirect when browser focus moves away", async () => {
  await resetWebsiteState({ personal: [auditDomain] });
  visibleTab = auditTab;
  listeners.windowFocused(chrome.windows.WINDOW_ID_NONE);
  await send("get");
  assert.deepEqual(tabUpdates, []);
});

test("a website blocked only in the inactive mode stays available", async () => {
  await resetWebsiteState({ focus: [auditDomain] });
  visibleTab = auditTab;
  listeners.tabActivated({ tabId: auditTab.id });
  await send("get");
  assert.deepEqual(dynamicRules, []);
  assert.deepEqual(tabUpdates, []);
});

test("adding an open site's domain to the inactive list leaves that tab alone", async () => {
  await resetWebsiteState();
  visibleTab = auditTab;
  assert.equal((await send("add", { profileId: "focus", domain: auditDomain })).ok, true);
  const { settings } = await send("get");
  assert.deepEqual(settings.blockedDomains.focus, [auditDomain]);
  assert.deepEqual(settings.blockedDomains.personal, []);
  assert.deepEqual(dynamicRules, []);
  assert.deepEqual(tabUpdates, []);
});

test("removing an overlapping child rule leaves the parent restriction active", async () => {
  const child = `news.${auditDomain}`;
  await resetWebsiteState({ personal: [auditDomain, child] });
  await send("remove", { profileId: "personal", domain: child });
  const { settings } = await send("get");
  assert.deepEqual(settings.blockedDomains.personal, [auditDomain]);
  visibleTab = { ...auditTab, url: `https://${child}/` };
  listeners.tabActivated({ tabId: auditTab.id });
  await send("get");
  assert.deepEqual(tabUpdates, [auditRedirect]);
});

test("removing a parent rule leaves a separately listed child restricted", async () => {
  const child = `news.${auditDomain}`;
  await resetWebsiteState({ personal: [auditDomain, child] });
  await send("remove", { profileId: "personal", domain: auditDomain });
  await send("get");
  assert.deepEqual(dynamicRules.map(rule => rule.condition.requestDomains), [[child]]);
  visibleTab = auditTab;
  listeners.tabActivated({ tabId: auditTab.id });
  await send("get");
  assert.deepEqual(tabUpdates, []);
});

test("pasting another path from an existing blocked domain does not duplicate it", async () => {
  await resetWebsiteState({ personal: [auditDomain] });
  assert.equal((await send("add", { profileId: "personal", domain: `http://${auditDomain}:8080/new` })).ok, false);
  assert.deepEqual((await send("get")).settings.blockedDomains.personal, [auditDomain]);
  assert.equal(dynamicRules.length, 1);
});

test("two concurrent additions of the same domain produce one saved website", async () => {
  await resetWebsiteState();
  const options = { profileId: "personal", domain: auditDomain };
  const results = await Promise.all([send("add", options), send("add", options)]);
  assert.deepEqual(results.map(result => result.ok), [true, false]);
  assert.deepEqual((await send("get")).settings.blockedDomains.personal, [auditDomain]);
});

test("two concurrent additions of different domains retain both websites", async () => {
  await resetWebsiteState();
  const names = [auditDomain, "another.example"];
  const results = await Promise.all(names.map(domain => send("add", { profileId: "personal", domain })));
  assert.deepEqual(results.map(result => result.ok), [true, true]);
  assert.deepEqual((await send("get")).settings.blockedDomains.personal, names);
  assert.deepEqual(dynamicRules.map(rule => rule.condition.requestDomains[0]), names);
});

test("the last available blocklist slot can be used", async () => {
  const existing = Array.from({ length: 499 }, (_, index) => `entry${index}.example`);
  await resetWebsiteState({ personal: existing });
  assert.equal((await send("add", { profileId: "personal", domain: auditDomain })).ok, true);
  assert.equal((await send("get")).settings.blockedDomains.personal.at(-1), auditDomain);
  assert.equal(dynamicRules.length, 500);
});

test("removing a domain from a full blocklist frees one slot", async () => {
  const existing = Array.from({ length: 500 }, (_, index) => `entry${index}.example`);
  await resetWebsiteState({ personal: existing });
  assert.equal((await send("remove", { profileId: "personal", domain: existing[0] })).ok, true);
  assert.equal((await send("add", { profileId: "personal", domain: auditDomain })).ok, true);
  const { settings } = await send("get");
  assert.deepEqual(settings.blockedDomains.personal, [...existing.slice(1), auditDomain]);
  assert.equal(dynamicRules.length, 500);
});

test("one mode can use its final slot with the other mode already full", async () => {
  const focus = Array.from({ length: 500 }, (_, index) => `focus${index}.example`);
  const personal = Array.from({ length: 499 }, (_, index) => `personal${index}.example`);
  await resetWebsiteState({ focus, personal });
  assert.equal((await send("add", { profileId: "personal", domain: auditDomain })).ok, true);
  const { settings } = await send("get");
  assert.deepEqual(settings.blockedDomains.focus, focus);
  assert.deepEqual(settings.blockedDomains.personal, [...personal, auditDomain]);
  assert.equal(dynamicRules.length, 500);
});

test("startup handles an oversized saved list while retaining the first 500 domains", async () => {
  const personal = Array.from({ length: 510 }, (_, index) => `entry${index}.example`);
  await resetWebsiteState({ personal });
  const { settings } = await send("get");
  assert.deepEqual(settings.blockedDomains.personal, personal.slice(0, 500));
  assert.deepEqual(dynamicRules.map(rule => rule.condition.requestDomains[0]), personal.slice(0, 500));
});

test("saving Study websites preserves the active mode and custom domains", async () => {
  await resetWebsiteState({ focus: ["class.example"], personal: ["personal.example"] });
  await send("youtube", { profileId: "focus", config: { shorts: "first", blockedChannels: ["@games"] } });
  await send("add", { profileId: "study", domain: "custom-study.example" });
  const result = await send("studyWebsites", { domains: ["poki.com"] });
  assert.equal(result.ok, true);
  assert.equal(result.settings.activeProfileId, "personal");
  assert.deepEqual(result.settings.blockedDomains, { focus: ["class.example"], personal: ["personal.example"], study: ["custom-study.example", "poki.com"] });
  assert.deepEqual(result.settings.youtube.focus.blockedChannels, ["@games"]);
  assert.equal(result.settings.youtube.focus.shorts, "first");
  assert.deepEqual(dynamicRules.map(rule => rule.condition.requestDomains[0]), ["personal.example"]);
  await send("mode", { profileId: "study" });
  assert.deepEqual(dynamicRules.map(rule => rule.condition.requestDomains[0]), ["custom-study.example", "poki.com"]);
  assert.match(dynamicRules[0].action.redirect.url, /mode=study/);
});

test("failed Study saves leave both the mode and website rules in their previous state", async () => {
  await resetWebsiteState({ personal: ["personal.example"] });
  const before = (await send("get")).settings;
  failStorage = true;
  try {
    assert.equal((await send("studyWebsites", { domains: ["poki.com"] })).ok, false);
  } finally {
    failStorage = false;
  }
  assert.deepEqual((await send("get")).settings, before);
  assert.deepEqual(dynamicRules.map(rule => rule.condition.requestDomains[0]), ["personal.example"]);
});

test("an earlier Study overlay migrates to Study Mode with its saved website list", async () => {
  stored = {
    activeProfileId: "focus",
    study: { focus: true, personal: false },
    blockedDomains: { focus: ["poki.com", "custom.example"], personal: ["personal.example"] },
    youtube: { focus: { hideSidebar: true, allowedChannels: ["@manual"] } },
  };
  listeners.startup();
  const { settings } = await send("get");
  assert.equal(stored.activeProfileId, "study");
  assert.equal(settings.activeProfileId, "study");
  assert.deepEqual(settings.blockedDomains.study, ["poki.com", "custom.example"]);
  assert.deepEqual(settings.blockedDomains.focus, ["poki.com", "custom.example"]);
  assert.deepEqual(settings.youtube.focus.allowedChannels, ["@manual"]);
  await send("mode", { profileId: "focus" });
  assert.equal((await send("get")).settings.activeProfileId, "focus");
});

test("an intentionally empty Study Mode blocklist stays empty after a reload", async () => {
  stored = { activeProfileId: "study", blockedDomains: { study: [] }, study: { focus: true } };
  listeners.startup();
  const { settings } = await send("get");
  assert.equal(settings.activeProfileId, "study");
  assert.deepEqual(settings.blockedDomains.study, []);
  assert.deepEqual(dynamicRules, []);
});
