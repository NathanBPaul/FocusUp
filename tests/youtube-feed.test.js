import test from "node:test";
import assert from "node:assert/strict";
import "../src/core/youtube.js";
import "../src/core/youtube-feed.js";

const api = globalThis.FocusUpYouTubeFeed;
const handles = Array.from({ length: 13 }, (_, index) => "@creator" + (index + 1));
const video = (channel, rank) => ({
  id: String(channel * 10 + rank + 1).padStart(11, "0"),
  title: "Video " + (rank + 1),
});

test("normalizes approved channels and groups at most 12 at a time", () => {
  assert.deepEqual(api.normalizeChannels([
    "@MustardChannel",
    "https://www.youtube.com/@mustardchannel/videos",
    "UC1234567890123456789012",
  ]), ["@mustardchannel", "UC1234567890123456789012"]);
  assert.deepEqual(api.groups(handles).map(group => group.length), [12, 1]);
  assert.throws(() => api.normalizeChannels(["Display Name"]), /@handle or channel ID/);
  assert.throws(() => api.groups(handles, 13), /1–12/);
});

test("starts all requests together and returns exactly five unique videos per channel", async () => {
  const started = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const channels = handles.slice(0, 12);
  const operation = api.loadGroup(channels, {
    timeoutMs: 1000,
    fetchPage: async (channel, request) => {
      assert.equal(request.credentials, "omit");
      assert.equal(request.cache, "no-store");
      started.push(channel);
      await gate;
      return channel;
    },
    parsePage: channel => {
      const number = Number(channel.match(/creator(\d+)/)[1]);
      return {
        id: "UC" + String(number).padStart(22, "0"),
        aliases: [channel],
        videos: Array.from({ length: 5 }, (_, rank) => video(number, rank)),
      };
    },
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(started.length, 12);
  release();
  const results = await operation;
  assert.equal(results.length, 12);
  assert.ok(results.every(result => result.videos.length === 5));
  assert.ok(results.every(result => new Set(result.videos.map(item => item.id)).size === 5));
});

test("fails the whole group when a channel has fewer than five or duplicate videos", async () => {
  const channels = handles.slice(0, 3);
  await assert.rejects(api.loadGroup(channels, {
    fetchPage: async channel => channel,
    parsePage: channel => {
      const number = Number(channel.match(/creator(\d+)/)[1]);
      return { videos: Array.from({ length: number === 2 ? 4 : 5 }, (_, rank) => video(number, rank)) };
    },
  }), /exactly five/);

  await assert.rejects(api.loadGroup(channels.slice(0, 1), {
    fetchPage: async channel => channel,
    parsePage: () => ({ videos: [video(1, 0), video(1, 0), video(1, 1), video(1, 2), video(1, 3)] }),
  }), /duplicate/);
});

test("aborts stalled requests at the group deadline", async () => {
  let observedSignal;
  const started = performance.now();
  await assert.rejects(api.loadGroup(handles.slice(0, 2), {
    timeoutMs: 40,
    fetchPage: (_, request) => {
      observedSignal = request.signal;
      return new Promise(() => {});
    },
  }), /five-second deadline/);
  assert.ok(performance.now() - started < 500);
  assert.equal(observedSignal.aborted, true);
});

test("parses the selected Videos tab, skips Shorts and verifies channel identity", () => {
  const channelId = "UC1234567890123456789012";
  const entries = Array.from({ length: 5 }, (_, rank) => {
    const id = String(rank + 1).padStart(11, "0");
    return { richItemRenderer: { content: { lockupViewModel: {
      contentId: id,
      contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
      metadata: { lockupMetadataViewModel: {
        title: { content: "Recent " + rank },
        metadataRows: [{ metadataParts: [
          { text: { content: "1.2M views" } },
          { text: { content: "2 years ago" } },
        ] }],
      } },
      contentImage: { thumbnailViewModel: { overlays: [{ thumbnailOverlayBadgeViewModel: {
        thumbnailBadges: [{ thumbnailBadgeViewModel: { text: rank === 0 ? "12:34" : "1:02:03" } }],
      } }] } },
      rendererContext: { commandContext: { onTap: { innertubeCommand: {
        commandMetadata: { webCommandMetadata: { url: "/watch?v=" + id } },
      } } } },
    } } } };
  });
  const short = { richItemRenderer: { content: { lockupViewModel: {
    contentId: "99999999999",
    contentType: "LOCKUP_CONTENT_TYPE_SHORTS",
    metadata: { lockupMetadataViewModel: { title: { content: "Short" } } },
  } } } };
  const data = {
    metadata: { channelMetadataRenderer: {
      externalId: channelId,
      title: "Creator",
      ownerUrls: ["https://www.youtube.com/@creator1"],
    } },
    contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: {
      selected: true,
      tabIdentifier: "videos",
      endpoint: { browseEndpoint: { browseId: channelId } },
      content: { richGridRenderer: { contents: [entries[0], entries[0], short, ...entries.slice(1)] } },
    } }] } },
  };
  const html = "<script>var ytInitialData = " + JSON.stringify(data) + ";</script>";
  const parsed = api.parseUploads(html, "@creator1");
  assert.equal(parsed.videos.length, 5);
  assert.equal(parsed.videos[0].title, "Recent 0");
  assert.equal(parsed.videos[0].duration, "12:34");
  assert.equal(parsed.videos[0].views, "1.2M views");
  assert.equal(parsed.videos[0].published, "2 years ago");
  assert.equal(parsed.videos[1].duration, "1:02:03");
  assert.equal(new Set(parsed.videos.map(item => item.id)).size, 5);
  assert.throws(() => api.parseUploads(html, "@anothercreator"), /different channel/);
  const differentId = "UC2222222222222222222222";
  assert.throws(() => api.parseUploads(html, differentId, "https://www.youtube.com/channel/" + differentId + "/videos"), /different channel/);
  assert.equal(api.parseUploads(html, channelId).id, channelId);
});
