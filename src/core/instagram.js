// Shared policy for the Instagram controls FocusUp supports.
(() => {
  const defaults = () => ({
    reels: "allow",
    reelLimit: 1,
    blockExplore: false,
    hideFeed: false,
  });
  function normalize(raw = {}) {
    const next = defaults();
    for (const key of ["blockExplore", "hideFeed"]) {
      if (typeof raw[key] === "boolean") {
        next[key] = raw[key];
      }
    }
    if (["allow", "limit", "block"].includes(raw.reels)) {
      next.reels = raw.reels;
    }
    if (raw.reelLimit !== undefined) {
      if (!Number.isInteger(raw.reelLimit) || raw.reelLimit < 1 || raw.reelLimit > 10) {
        throw new Error("Choose a Reel limit between 1 and 10.");
      }
      next.reelLimit = raw.reelLimit;
    }
    return next;
  }
  function route(path) {
    if (/^\/direct(?:\/|$)/.test(path)) {
      return "messages";
    }
    if (/^\/reels?(?:\/|$)/.test(path)) {
      return "reels";
    }
    if (/^\/explore(?:\/|$)/.test(path)) {
      return "explore";
    }
    if (/^\/(p|tv)(?:\/|$)/.test(path)) {
      return "post";
    }
    if (path === "/") {
      return "home";
    }
    if (/^\/[a-z0-9_.]{1,30}\/reels?(?:\/|$)/i.test(path)) {
      return "reels";
    }
    return "other";
  }
  function reason(path, config) {
    const type = route(path);
    // Messaging itself stays accessible. A Reel opened on a separate Reel page follows Reel settings.
    if (type === "messages") {
      return "";
    }
    if (type === "reels" && config.reels === "block") {
      return "Reels are blocked";
    }
    if (type === "explore" && config.blockExplore) {
      return "Explore is blocked";
    }
    return "";
  }
  function allowedInStudy(path) {
    return route(path) === "messages" ||
      /^\/(?:accounts\/(?:login|onetap|two_factor|password\/reset)|challenge|checkpoint)(?:\/|$)/.test(path);
  }
  function visitTracker() {
    const seen = new Set();
    return {
      reset() {
        seen.clear();
      },
      allows(key, limit) {
        if (!key) {
          return false;
        }
        if (seen.has(key)) {
          return true;
        }
        if (seen.size >= limit) {
          return false;
        }
        seen.add(key);
        return true;
      },
    };
  }
  globalThis.FocusUpInstagram = Object.freeze({
    defaults,
    normalize,
    route,
    reason,
    allowedInStudy,
    visitTracker,
  });
})();
