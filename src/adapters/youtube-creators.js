// Resolve channel handles and IDs through public YouTube channel metadata.
// No display-name matching: recommendations and descriptions are never aliases.
(() => {
  const api = globalThis.FocusUpYouTube;
  function identity(value) {
    try {
      const url = new URL(value, "https://www.youtube.com");
      if (!["https:", "http:"].includes(url.protocol)) return "";
      if (!["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) return "";
      const path = decodeURIComponent(url.pathname).match(/^\/(?:@[^/]+|channel\/UC[\w-]{22})(?=\/|$)/)?.[0];
      return path ? api.channel(path) : "";
    } catch { return ""; }
  }
  function metadata(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const ids = new Set();
    for (const node of doc.querySelectorAll('link[rel="canonical"], meta[property="og:url"], meta[itemprop="channelId"]')) {
      const value = node.getAttribute("href") || node.getAttribute("content");
      try { ids.add(api.channel(value)); } catch {}
    }
    // Read only the channel's metadata object, never IDs in recommended videos.
    for (const script of doc.querySelectorAll("script")) {
      const text = script.textContent;
      const match = /"channelMetadataRenderer"\s*:\s*\{/.exec(text);
      if (!match) continue;
      const start = match.index + match[0].length - 1;
      let depth = 0, quoted = false, escaped = false;
      for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') quoted = false;
        } else if (ch === '"') quoted = true;
        else if (ch === "{") depth++;
        else if (ch === "}" && --depth === 0) {
          try {
            const data = JSON.parse(text.slice(start, i + 1));
            for (const value of [data.externalId, data.channelUrl, data.vanityChannelUrl, ...(data.ownerUrls || [])]) {
              try { ids.add(api.channel(value)); } catch {}
            }
          } catch {}
          break;
        }
      }
    }
    return [...ids];
  }
  function create(onUpdate) {
    const records = new Map();
    let active = 0;
    const queue = [];
    function pump() {
      while (active < 4 && queue.length) {
        const { id, record } = queue.shift();
        active++;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const path = id.startsWith("@") ? id : "channel/" + id;
        fetch("https://www.youtube.com/" + encodeURI(path), { credentials: "omit", signal: controller.signal })
          .then(response => response.ok ? response.text() : "")
          .then(html => {
            const aliases = metadata(html);
            // A consent/redirect page must not associate unrelated channels.
            if (aliases.includes(id)) record.aliases = aliases;
          })
          .catch(() => {})
          .finally(() => {
            clearTimeout(timer);
            record.done = true;
            active--;
            onUpdate();
            pump();
          });
      }
    }
    function prepare(config) {
      for (const id of new Set([...(config.strictChannels ? config.allowedChannels : []), ...config.blockedChannels])) {
        if (!records.has(id)) {
          const record = { aliases: [id], done: false };
          records.set(id, record);
          queue.push({ id, record });
        }
      }
      pump();
    }
    function expand(ids) {
      return [...new Set(ids.flatMap(id => records.get(id)?.aliases || [id]))];
    }
    function remember(id, aliases) {
      const record = records.get(id);
      if (record) {
        record.aliases = aliases;
        record.done = true;
      } else {
        records.set(id, { aliases, done: true });
      }
    }
    function rules(config) {
      return { ...config, allowedChannels: expand(config.allowedChannels), blockedChannels: expand(config.blockedChannels) };
    }
    function pending(config) {
      return [...config.allowedChannels, ...config.blockedChannels].some(id => records.get(id)?.done === false);
    }
    return { prepare, remember, rules, pending };
  }
  globalThis.FocusUpYouTubeCreators = Object.freeze({ identity, metadata, create });
})();
