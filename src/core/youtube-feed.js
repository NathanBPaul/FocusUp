// Fetch and validate a fresh set of recent regular videos for YouTube Home.
(() => {
  "use strict";
  const youtube = globalThis.FocusUpYouTube;
  const GROUP_SIZE = 12;
  const VIDEO_COUNT = 5;
  const DEADLINE_MS = 5000;
  const CHANNEL_ID = /^UC[\w-]{22}$/;
  const VIDEO_ID = /^[\w-]{11}$/;

  function identity(value) {
    try { return youtube.channel(value); } catch { return ""; }
  }

  function normalizeChannels(input) {
    if (!Array.isArray(input)) throw new TypeError("Channels must be a list.");
    const output = [];
    const seen = new Set();
    for (const value of input) {
      if (typeof value !== "string" || !value.trim()) continue;
      const channel = identity(value);
      if (!channel) throw new Error("Use a YouTube @handle or channel ID for: " + value);
      const key = channel.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      output.push(channel);
    }
    return output;
  }

  function groups(input, size = GROUP_SIZE) {
    if (!Number.isInteger(size) || size < 1 || size > GROUP_SIZE) {
      throw new RangeError("Groups can contain 1–12 channels.");
    }
    const channels = normalizeChannels(input);
    const output = [];
    for (let index = 0; index < channels.length; index += size) {
      output.push(channels.slice(index, index + size));
    }
    return output;
  }

  function getInitialData(html) {
    const marker = /(?:\bvar\s+ytInitialData|window\.ytInitialData)\s*=/g;
    const match = marker.exec(html);
    if (!match) throw new Error("YouTube did not return channel data.");
    const start = html.indexOf("{", marker.lastIndex);
    if (start < 0) throw new Error("YouTube channel data is incomplete.");
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let index = start; index < html.length; index++) {
      const char = html[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === "{") depth++;
      else if (char === "}" && --depth === 0) return JSON.parse(html.slice(start, index + 1));
    }
    throw new Error("YouTube channel data is incomplete.");
  }

  function readText(value) {
    if (typeof value === "string") return value;
    if (!value || typeof value !== "object") return "";
    if (typeof value.simpleText === "string") return value.simpleText;
    if (typeof value.content === "string") return value.content;
    if (Array.isArray(value.runs)) return value.runs.map(run => run.text || "").join("");
    return "";
  }

  function findDuration(value) {
    const durationPattern = /^(?:\d+:[0-5]\d|\d+:[0-5]\d:[0-5]\d)$/;
    const pending = [value];
    const seen = new Set();
    while (pending.length) {
      const item = pending.pop();
      if (!item || typeof item !== "object" || seen.has(item)) {
        if (typeof item === "string" && durationPattern.test(item)) return item;
        continue;
      }
      seen.add(item);
      if (Array.isArray(item)) pending.push(...item);
      else pending.push(...Object.values(item));
    }
    return "";
  }

  function videoMetadata(modern, classic) {
    const model = modern?.metadata?.lockupMetadataViewModel;
    const parts = (Array.isArray(model?.metadataRows) ? model.metadataRows : [])
      .flatMap(row => Array.isArray(row.metadataParts) ? row.metadataParts.map(part => readText(part.text || part)) : [])
      .filter(Boolean);
    return {
      views: readText(classic?.viewCountText) || parts[0] || "",
      published: readText(classic?.publishedTimeText) || parts[1] || "",
    };
  }

  function parseUploads(html, requestedValue, finalUrl) {
    const requested = identity(requestedValue);
    if (!requested) throw new Error("The approved channel could not be checked.");
    const data = getInitialData(html);
    const channel = data.metadata?.channelMetadataRenderer;
    const id = channel?.externalId;
    if (!CHANNEL_ID.test(id || "")) throw new Error("Could not verify the channel.");
    if (CHANNEL_ID.test(requested) && requested !== id) {
      throw new Error("YouTube returned a different channel.");
    }

    const aliases = new Set([id]);
    for (const value of [channel.vanityChannelUrl, ...(Array.isArray(channel.ownerUrls) ? channel.ownerUrls : [])]) {
      const alias = identity(value);
      if (alias) aliases.add(alias);
    }
    const landed = identity(finalUrl);
    if (landed === requested || landed === id) aliases.add(landed);
    if (!aliases.has(requested) && landed !== id) throw new Error("YouTube returned a different channel.");

    const browse = data.contents?.twoColumnBrowseResultsRenderer || data.contents?.singleColumnBrowseResultsRenderer;
    const tabs = Array.isArray(browse?.tabs) ? browse.tabs : [];
    const selected = tabs.map(item => item.tabRenderer).filter(Boolean).find(tab => {
      const path = tab.endpoint?.commandMetadata?.webCommandMetadata?.url;
      return tab.selected === true && (tab.tabIdentifier === "videos" || /\/videos(?:[?#]|$)/.test(path || ""));
    });
    const browseId = selected?.endpoint?.browseEndpoint?.browseId;
    if (!selected || (browseId && browseId !== id)) {
      throw new Error("YouTube did not return the channel's Videos tab.");
    }
    const items = selected.content?.richGridRenderer?.contents;
    if (!Array.isArray(items)) throw new Error("The channel's recent videos are unavailable.");

    const videos = [];
    const seen = new Set();
    for (const item of items) {
      const card = item.richItemRenderer?.content;
      const modern = card?.lockupViewModel;
      const classic = card?.videoRenderer;
      const videoId = modern?.contentId || classic?.videoId;
      if (!VIDEO_ID.test(videoId || "") || seen.has(videoId)) continue;
      if (modern && modern.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO") continue;
      const command = modern?.rendererContext?.commandContext?.onTap?.innertubeCommand || classic?.navigationEndpoint;
      const path = command?.commandMetadata?.webCommandMetadata?.url;
      if (typeof path !== "string" || !path.startsWith("/watch?")) continue;
      if (new URL(path, "https://www.youtube.com").searchParams.get("v") !== videoId) continue;
      const title = modern?.metadata?.lockupMetadataViewModel?.title?.content ||
        classic?.title?.simpleText || classic?.title?.runs?.map(run => run.text).join("");
      if (typeof title !== "string" || !title.trim()) continue;
      seen.add(videoId);
      const duration = findDuration([
        classic?.lengthText,
        classic?.thumbnailOverlays,
        modern?.lengthText,
        modern?.durationText,
        modern?.contentDuration,
        modern?.contentImage?.thumbnailViewModel,
        modern?.thumbnailViewModel,
      ]);
      videos.push({ id: videoId, title: title.trim(), duration, ...videoMetadata(modern, classic) });
      if (videos.length === VIDEO_COUNT) break;
    }
    if (videos.length !== VIDEO_COUNT) throw new Error("The channel has fewer than five readable recent videos.");
    return {
      id,
      name: typeof channel.title === "string" && channel.title.trim() ? channel.title.trim() : requested,
      aliases: [...aliases],
      videos,
    };
  }

  async function loadGroup(channels, options = {}) {
    const list = normalizeChannels(channels);
    if (list.length > GROUP_SIZE) throw new RangeError("Load at most 12 channels at a time.");
    if (!list.length) return [];

    const timeoutMs = options.timeoutMs ?? DEADLINE_MS;
    const maxConcurrent = Math.max(1, Math.min(GROUP_SIZE, options.maxConcurrent ?? GROUP_SIZE, list.length));
    const now = options.now ?? (() => performance.now());
    const deadline = now() + timeoutMs;
    const controller = new AbortController();
    const externalSignal = options.signal;
    const abortFromOutside = () => controller.abort(externalSignal.reason);
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort(externalSignal.reason);
      else externalSignal.addEventListener("abort", abortFromOutside, { once: true });
    }

    const fetchPage = options.fetchPage ?? (async (channel, request) => {
      const path = channel.startsWith("@") ? "/" + encodeURI(channel) : "/channel/" + channel;
      const response = await fetch("https://www.youtube.com" + path + "/videos", {
        credentials: "omit",
        cache: "no-store",
        signal: request.signal,
      });
      if (!response.ok) throw new Error("YouTube channel request failed (" + response.status + ").");
      return { html: await response.text(), url: response.url };
    });
    const parsePage = options.parsePage ?? parseUploads;
    const results = new Array(list.length);
    let nextIndex = 0;

    const worker = async () => {
      while (true) {
        if (controller.signal.aborted) throw new Error("Feed load cancelled.");
        const index = nextIndex++;
        if (index >= list.length) return;
        const channel = list[index];
        const page = await fetchPage(channel, {
          signal: controller.signal,
          credentials: "omit",
          cache: "no-store",
        });
        if (controller.signal.aborted || now() >= deadline) throw new Error("The five-second deadline was reached.");
        const parsed = parsePage(typeof page === "string" ? page : page.html, channel, typeof page === "string" ? undefined : page.url);
        if (!parsed || !Array.isArray(parsed.videos) || parsed.videos.length !== VIDEO_COUNT) {
          throw new Error("A channel did not provide exactly five videos.");
        }
        const ids = parsed.videos.map(video => video?.id);
        if (ids.some(id => typeof id !== "string" || !VIDEO_ID.test(id)) || new Set(ids).size !== VIDEO_COUNT) {
          throw new Error("A channel returned duplicate or unreadable videos.");
        }
        if (now() >= deadline) throw new Error("The five-second deadline was reached.");
        results[index] = { channel, ...parsed };
      }
    };

    let timer;
    const deadlinePromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("The five-second deadline was reached."));
      }, timeoutMs);
    });
    try {
      await Promise.race([Promise.all(Array.from({ length: maxConcurrent }, () => worker())), deadlinePromise]);
      if (now() >= deadline) throw new Error("The five-second deadline was reached.");
      return results;
    } catch (error) {
      controller.abort();
      throw error;
    } finally {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener("abort", abortFromOutside);
      controller.abort();
    }
  }

  globalThis.FocusUpYouTubeFeed = Object.freeze({
    GROUP_SIZE, VIDEO_COUNT, DEADLINE_MS, normalizeChannels, groups, parseUploads, loadGroup,
  });
})();
