import { test } from "node:test";
import assert from "node:assert/strict";
import { studyDomains } from "../src/core/study-preset.js";
import "../src/core/study-video.js";
import "../src/core/youtube.js";
import "../src/core/youtube-feed.js";
import "../src/core/instagram.js";

const video = globalThis.FocusUpStudyVideo;

test("Study includes 40 unique channel IDs across four Home groups", () => {
  const channels = video.approvedChannels;
  assert.equal(channels.length, 40);
  assert.equal(new Set(channels).size, 40);
  for (const channel of channels) assert.match(channel, /^UC[A-Za-z0-9_-]{22}$/);
  assert.deepEqual(FocusUpYouTubeFeed.groups(channels).map(group => group.length), [12, 12, 12, 4]);
});

test("Study merges selected websites with existing blocks and enforces the mode limit", () => {
  assert.deepEqual(studyDomains(["custom.example", "poki.com"], ["poki.com", "reddit.com"]),
    ["custom.example", "poki.com", "reddit.com"]);
  assert.throws(() => studyDomains([], ["youtube.com"]), /preview/);
  assert.throws(() => studyDomains(Array.from({ length: 500 }, (_, index) => `site${index}.example`), ["poki.com"]), /500 websites/);
});

test("Study checks regular, Short, embed and live IDs without trusting a playlist query", () => {
  for (const path of ["/watch?v=ytpJdnlu9ug&list=anything", "/shorts/ytpJdnlu9ug", "/embed/ytpJdnlu9ug", "/live/ytpJdnlu9ug"]) {
    assert.equal(video.videoId(new URL(path, "https://www.youtube.com")), "ytpJdnlu9ug");
  }
  assert.equal(video.videoId(new URL("https://www.youtube.com/playlist?list=ytpJdnlu9ug")), "");
  assert.equal(video.videoId(new URL("https://www.youtube.com/watch?v=short")), "");
  assert.equal(video.videoId(new URL("https://www.youtube.com/watch?v=ytpJdnlu9ug&v=abcdefghijk")), "");
});

test("Study preserves a same-origin search URL and rejects foreign or non-results returns", () => {
  const origin = "https://www.youtube.com";
  const exact = `${origin}/results?search_query=truss+analysis&sp=EgIQAQ%253D%253D`;
  assert.equal(video.searchDestination(exact, origin), exact);
  assert.equal(video.searchDestination(`${origin}/results`, origin), "");
  assert.equal(video.searchDestination("https://elsewhere.example/results?search_query=math", origin), "");
  assert.equal(video.searchDestination(`${origin}/watch?v=ytpJdnlu9ug`, origin), "");
});

for (const [title, description, expected] of [
  ["Truss analysis tutorial: method of joints", "Learn to calculate member forces using a worked example.", "allow"],
  ["Analysis of the truss system", "In this lecture, we calculate member forces using the method of joints.", "allow"],
  ["Python recursion explained", "We trace the call stack and solve two practice problems.", "allow"],
  ["गणित कक्षा 10", "उदाहरण के साथ अध्याय समझें", "allow"],
  ["Photosynthesis explained", "0:00 Introduction\n1:15 Chloroplasts", "allow"],
  ["Study with me: Physics exam vlog", "Learn and solve on camera.", "block"],
  ["Reacting to a lecture | prank", "Python tutorial and worked example.", "block"],
  ["Study motivation for JEE", "Blast through the syllabus while this music plays.", "block"],
  ["Fourier transform", "", "unknown"],
  ["Everything you need to know", "Watch all the way through!", "unknown"],
]) {
  test(`Study classifies metadata for ${title}`, () => {
    assert.equal(video.classify({ title, description, chapters: video.chapterCount(description) }, "abcdefghijk"), expected);
  });
}

test("Study recognizes preapproved videos and channel identities without approving a channel based on its display name", () => {
  assert.equal(video.classify({}, "ytpJdnlu9ug"), "allow");
  assert.equal(video.classify({ title: "Specific lesson", channelId: "UCEBb1b_L6zDS3xTUrIALZOw" }, "abcdefghijk"), "allow");
  assert.equal(video.classify({ title: "Specific lesson", channelId: "MIT OpenCourseWare" }, "abcdefghijk"), "unknown");
});

test("Study reads only the selected video's player metadata, including escaped text", () => {
  const id = "ytpJdnlu9ug";
  const player = { videoDetails: { videoId: id, title: 'Data \"{test}\"', shortDescription: "2:00 Lesson", channelId: "UCEBb1b_L6zDS3xTUrIALZOw" } };
  const source = `var ytInitialPlayerResponse = ${JSON.stringify(player)};`;
  assert.equal(video.readPlayerResponse(source, id).title, player.videoDetails.title);
  assert.equal(video.readPlayerResponse(source, "abcdefghijk"), null);
  assert.equal(video.readPlayerResponse("var ytInitialPlayerResponse = {bad}", id), null);
});

test("Instagram Study allows inbox, threads and sign-in routes while sending browsing back to the inbox", () => {
  const allowed = globalThis.FocusUpInstagram.allowedInStudy;
  for (const path of ["/direct/inbox/", "/direct/t/123/", "/accounts/login/", "/challenge/123/"]) assert.equal(allowed(path), true, path);
  for (const path of ["/", "/explore/", "/nasa/", "/reel/test/", "/p/post/", "/accounts/edit/", "/direct-messages/"]) assert.equal(allowed(path), false, path);
});
