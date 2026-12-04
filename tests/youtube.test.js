import { test } from "node:test";
import assert from "node:assert/strict";
import "../src/core/youtube.js";
import "../src/adapters/youtube-creators.js";
const api = globalThis.FocusUpYouTube;
test("rendered creator links accept channel tabs and reject unrelated destinations", () => {
  const { identity } = globalThis.FocusUpYouTubeCreators;
  assert.equal(identity("https://www.youtube.com/@MustardChannel/videos"), "@mustardchannel");
  assert.equal(identity("/@MustardLongHaul/featured"), "@mustardlonghaul");
  assert.equal(identity("https://www.youtube.com/%40MustardChannel/videos"), "@mustardchannel");
  assert.equal(identity("https://m.youtube.com/channel/UC1ZBQ-F-yktYD4m5AzM6pww/videos"), "UC1ZBQ-F-yktYD4m5AzM6pww");
  assert.equal(identity("https://example.com/@MustardChannel"), "");
  assert.equal(identity("ftp://www.youtube.com/@MustardChannel"), "");
  assert.equal(identity("/watch?v=other"), "");
});
test("YouTube defaults and channel normalization", () => {
  assert.equal(api.defaults().allowVideos, true);
  assert.equal(api.defaults().hideComments, false);
  assert.equal(api.normalize({ hideComments: true }).hideComments, true);
  assert.equal(api.channel("https://www.youtube.com/@Example"), "@example");
  assert.equal(api.channel("https://www.youtube.com/@MustardChannel/videos"), "@mustardchannel");
  assert.throws(() => api.channel("https://evil.org/@example"));
  assert.throws(() => api.channel("Display name"));
  assert.throws(() => api.channel("@abc/videos"));
  assert.deepEqual(api.normalize({ allowedChannels: ["@Example", "@example"] }).allowedChannels, [
    "@example",
  ]);
  assert.throws(() => api.normalize({ strictChannels: true }), /at least one valid approved channel/);
  assert.equal(Object.hasOwn(api.normalize({ allowSearch: false }), "allowSearch"), false);
});
test("malformed saved channels preserve valid entries and all other restrictions", () => {
  const stored = {
    strictChannels: true, shorts: "block", hideHome: true, hideComments: true,
    allowedChannels: ["@MustardChannel", "Mustard", null, "https://www.youtube.com/@MustardLongHaul/videos"],
    blockedChannels: ["@Other", "invalid name"],
  };
  const config = api.readStored(stored);
  assert.deepEqual(config.allowedChannels, ["@mustardchannel", "@mustardlonghaul"]);
  assert.deepEqual(config.blockedChannels, ["@other"]);
  for (const key of ["strictChannels", "hideHome", "hideComments"]) assert.equal(config[key], true);
  assert.equal(config.shorts, "block");
  assert.equal(stored.allowedChannels.length, 4, "reading does not overwrite stored data");
  assert.deepEqual(api.readStored(null), api.defaults());
  assert.equal(api.readStored({ strictChannels: true, allowedChannels: [] }).strictChannels, false);
  assert.equal(api.readStored({ strictChannels: true, allowedChannels: ["display name"] }).strictChannels, false);
  assert.throws(() => api.normalize(stored), "new invalid input is still rejected");
});
test("page policy, unknown channels and explicit block precedence", () => {
  const config = {
    ...api.defaults(),
    strictChannels: true,
    allowedChannels: ["@study"],
    blockedChannels: ["@games"],
  };
  assert.equal(api.reason("/watch", config, ["@study"]), "");
  assert.match(api.reason("/watch", config, []), /identified/);
  assert.match(api.reason("/watch", config, ["@other"]), /allowed channels/);
  assert.match(
    api.reason("/watch", { ...config, blockedChannels: ["@study"] }, ["@study"]),
    /blocked/,
  );
  assert.match(api.reason("/shorts/a", { ...config, shorts: "block" }, ["@study"]), /Shorts/);
  assert.equal(api.reason("/results", { ...config, allowSearch: false }), "");
  assert.match(
    api.reason("/feed/subscriptions", { ...config, allowSubscriptions: false }),
    /Subscriptions/,
  );
  assert.equal(api.reason("/", config), "");
  assert.match(api.reason("/@games/videos", config, ["@games"]), /blocked/);
  assert.equal(api.reason("/@study/videos", config, ["@study"]), "");
  assert.match(api.reason("/embed/id", { ...config, allowVideos: false }), /Watching videos/);
});

 test("sidebar restrictions use destination paths, including absolute URLs", () => {
  const config = { ...api.defaults(), shorts: "block", hideSidebar: true, allowSubscriptions: false };
  for (const href of ["/shorts", "/shorts/", "https://www.youtube.com/shorts/abc", "/feed/subscriptions", "/feed/trending", "/gaming", "/", "/feed/history", "/@study"]) {
    assert.equal(api.hideSidebarLink(href, config), true, href);
  }
  for (const href of ["https://example.com/shorts/"]) {
    assert.equal(api.hideSidebarLink(href, config), false, href);
  }
  assert.equal(api.hideSidebarLink("/shorts", api.defaults()), false);
  assert.equal(api.hideSidebarLink("/feed/subscriptions", api.defaults()), false);
  assert.equal(api.hideSidebarLink("/gaming", api.defaults()), false);
});
