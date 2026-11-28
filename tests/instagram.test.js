import { test } from "node:test";
import assert from "node:assert/strict";
import "../src/core/instagram.js";

const api = globalThis.FocusUpInstagram;

test("Instagram settings default to permissive access and validate Reel limits", () => {
  assert.deepEqual(api.normalize({}), {
    reels: "allow",
    reelLimit: 1,
    blockExplore: false,
    hideFeed: false,
  });
  assert.equal(api.normalize({ blockExplore: "true" }).blockExplore, false);
  for (const reelLimit of [0, 11, 20, 1.5, "2"]) {
    assert.throws(() => api.normalize({ reelLimit }));
  }
  assert.equal(api.normalize({ reelLimit: 10 }).reelLimit, 10);
  assert.equal(api.route("/accounts/login/"), "other");
});

test("Reel, Explore and messaging rules stay independent", () => {
  const config = { ...api.defaults(), reels: "block", blockExplore: true };
  assert.match(api.reason("/reel/one/", config), /Reels/);
  assert.match(api.reason("/explore/", config), /Explore/);
  assert.equal(api.reason("/direct/t/thread/", config), "");
  assert.equal(api.reason("/notifications/", config), "");
  assert.equal(api.reason("/settings/", config), "");
  assert.equal(api.route("/reels/one/"), "reels");
  assert.equal(api.route("/nasa/reels/"), "reels");
  assert.equal(api.route("/nasa/reel/one/"), "reels");
  assert.match(api.reason("/nasa/reel/one/", config), /Reels/);
});

test("Reel allowance tracks distinct Reels and resets between visits", () => {
  const visit = api.visitTracker();
  assert.equal(visit.allows("", 1), false);
  assert.equal(visit.allows("one", 1), true);
  assert.equal(visit.allows("one", 1), true);
  assert.equal(visit.allows("two", 1), false);
  assert.equal(visit.allows("two", 2), true);
  assert.equal(visit.allows("three", 2), false);
  visit.reset();
  assert.equal(visit.allows("three", 1), true);
});
