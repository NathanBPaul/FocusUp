(() => {
  const api = globalThis.FocusUpYouTube;
  const shortsGuard = globalThis.FocusUpShortsGuard;
  const autoplayRestoreKey = "__focusup_autoplay_restore";
  const sidebarRows = "ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer, ytm-pivot-bar-item-renderer";
  const creatorLinks = [
    "ytd-channel-name a", "yt-content-metadata-view-model a", ".yt-core-attributed-string a",
    "ytm-channel-name a", "a.slim-owner-icon-and-title", "a.reel-player-header-channel-link",
  ].join(", ");
  const videoCards = [
    "ytd-video-renderer", "ytd-grid-video-renderer", "ytd-rich-item-renderer", "ytd-compact-video-renderer",
    "ytd-playlist-video-renderer", "yt-lockup-view-model", "ytm-video-with-context-renderer",
    "ytm-compact-video-renderer",
  ].join(", ");
  let config = api.defaults(),
    mode = "personal",
    loaded = false,
    queued = false;
  let route = "",
    ready = false,
    loadSequence = 0;
  const classes = {
    hideRelated: "focusup-related",
    hideComments: "focusup-comments",
  };
  function creatorIds(links) {
    return [...new Set([...links].flatMap(link => {
      try {
        return [api.channel(link.href)];
      } catch {
        return [];
      }
    }))];
  }

  function identities() {
    const channelPath = location.pathname.match(/^\/(?:@[^/]+|channel\/[^/]+)/)?.[0];
    if (channelPath) {
      return creatorIds([{ href: channelPath }]);
    }
    if (location.pathname === "/watch") {
      const watch = document.querySelector("ytd-watch-flexy");
      if (watch && watch.getAttribute("video-id") !== new URLSearchParams(location.search).get("v")) {
        return [];
      }
      const owner = document.querySelector("ytd-watch-metadata #owner, ytd-watch-metadata ytd-video-owner-renderer, ytm-slim-owner-renderer");
      if (!owner) return [];
      return creatorIds(owner.querySelectorAll("a[href^='/@'], a[href^='/channel/'], " + creatorLinks));
    }
    if (/^\/shorts\//.test(location.pathname)) {
      const short = document.querySelector("ytd-reel-video-renderer[is-active], ytm-reel-video-renderer[is-active]");
      if (!short) return [];
      const id = short.getAttribute("video-id");
      if (id && id !== location.pathname.split("/")[2]) return [];
      return creatorIds(short.querySelectorAll(creatorLinks + ", #channel-info a, ytd-reel-player-header-renderer a"));
    }
    return [];
  }

  function updateSidebar() {
    document.querySelectorAll(sidebarRows).forEach(row => {
      const links = row.querySelectorAll("a[href]");
      const byDestination = [...links].some(link => api.hideSidebarLink(link.href, config));
      // ShortBlock also checks the title for YouTube variants without a usable href.
      const title = row.querySelector(".title, yt-formatted-string, .pivot-bar-item-title")?.textContent.trim();
      const labels = [title, row.getAttribute("aria-label"), row.querySelector("a")?.getAttribute("title")];
      const isShorts = labels.includes("Shorts") && (config.shorts !== "allow" || config.hideSidebar);
      const isSubscriptions = labels.includes("Subscriptions") && !config.allowSubscriptions;
      row.classList.toggle("focusup-sidebar-hidden", byDestination || isShorts || isSubscriptions);
    });
  }

  function updateCards() {
    const filter = config.strictChannels || config.blockedChannels.length;
    const cards = filter ? videoCards : ".focusup-channel-hidden";
    document.querySelectorAll(cards).forEach(card => {
      const ids = filter ? creatorIds(card.querySelectorAll(creatorLinks)) : [];
      const blocked = ids.some(id => config.blockedChannels.includes(id));
      const notAllowed = config.strictChannels && !ids.some(id => config.allowedChannels.includes(id));
      card.classList.toggle("focusup-channel-hidden", blocked || notAllowed);
    });
    document.querySelectorAll("ytd-rich-shelf-renderer, ytd-shelf-renderer").forEach(shelf => {
      const title = shelf.querySelector("#rich-shelf-header #title, #title")?.textContent.trim();
      shelf.classList.toggle("focusup-shorts-shelf", config.shorts === "block" && title === "Shorts");
    });
  }

  function autoplayState(button) {
    const checked = button.querySelector(".ytp-autonav-toggle-button[aria-checked]")?.getAttribute("aria-checked")
      ?? button.getAttribute("aria-checked");
    if (checked === "true") return true;
    if (checked === "false") return false;
    const label = button.getAttribute("aria-label") || button.getAttribute("data-tooltip-title") || "";
    if (/autoplay is on/i.test(label)) return true;
    if (/autoplay is off/i.test(label)) return false;
    return null;
  }

  function syncAutoplay() {
    if (location.pathname !== "/watch") return;
    const button = document.querySelector("button.ytp-autonav-toggle, button[aria-label^='Autoplay is ']");
    if (!button) return;
    const state = autoplayState(button);
    if (state === null) return;
    let restore = false;
    try { restore = sessionStorage.getItem(autoplayRestoreKey) === "on"; } catch {}
    if (config.hideRelated && state) {
      try { sessionStorage.setItem(autoplayRestoreKey, "on"); } catch {}
      button.click();
    } else if (!config.hideRelated && restore) {
      if (!state) button.click();
      try { sessionStorage.removeItem(autoplayRestoreKey); } catch {}
    }
  }

  function gate(reason) {
    let overlay = document.getElementById("focusup-gate");
    document.documentElement.classList.toggle("focusup-gated", !!reason);
    if (!reason) {
      overlay?.remove();
      return;
    }
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "focusup-gate";
      overlay.setAttribute("role", "region");
      overlay.setAttribute("aria-label", "Blocked by your FocusUp settings");
      const panel = document.createElement("section"),
        title = document.createElement("h1"),
        text = document.createElement("p"),
        link = document.createElement("a");
      title.textContent = "FocusUp · YouTube";
      text.id = "focusup-reason";
      link.href = "https://www.youtube.com/";
      link.textContent = "Return to YouTube Home";
      panel.append(title, text, link);
      overlay.append(panel);
      document.documentElement.append(overlay);
    }
    const text =
      reason +
      ". You're using " +
      (mode === "focus" ? "Focus Mode" : "Personal Mode") +
      ". To change this, open FocusUp and choose Manage YouTube.";
    if (overlay.querySelector("#focusup-reason").textContent !== text) {
      overlay.querySelector("#focusup-reason").textContent = text;
    }
    document.querySelectorAll("video,audio").forEach((media) => {
      if (!media.paused) {
        media.pause();
      }
    });
  }
  function apply() {
    queued = false;
    if (!loaded || !document.documentElement) {
      return;
    }
    const key = location.pathname + location.search;
    if (key !== route) {
      route = key;
      // The watch renderer's video ID also protects history transitions without YouTube events.
      ready = true;
    }
    for (const [key, cls] of Object.entries(classes)) {
      document.documentElement.classList.toggle(cls, config[key]);
    }
    document.documentElement.classList.toggle("focusup-home", config.hideHome && location.pathname === "/");
    document.documentElement.classList.toggle("focusup-sidebar", config.hideSidebar);
    updateSidebar();
    updateCards();
    document.documentElement.classList.toggle("focusup-shorts", config.shorts === "block");
    syncAutoplay();
    shortsGuard.apply(config.shorts, mode);
    const channelRulesEnabled = config.strictChannels || config.blockedChannels.length;
    const ids = channelRulesEnabled && (ready || !document.querySelector("ytd-app")) ? identities() : [];
    // The Shorts guard owns the redirect and cooldown. Other playback rules use the gate.
    const reason = /^\/shorts(?:\/|$)/.test(location.pathname) && config.shorts === "block"
      ? "" : api.reason(location.pathname, config, ids);
    gate(reason);
  }
  function schedule() {
    if (queued) {
      return;
    }
    queued = true;
    setTimeout(apply, 100);
  }
  async function load() {
    const sequence = ++loadSequence;
    try {
      const stored = await chrome.storage.local.get([
        "activeProfileId",
        "youtube",
      ]);
      if (sequence !== loadSequence) {
        return;
      }
      const nextMode = stored.activeProfileId === "focus" ? "focus" : "personal";
      mode = nextMode;
      config = api.normalize(stored.youtube?.[mode]);
      loaded = true;
      schedule();
    } catch {
      if (sequence !== loadSequence || !document.documentElement) return;
      gate("Your YouTube settings couldn't be loaded. Please reload this tab");
    }
  }
  document.addEventListener("yt-navigate-start", () => {
    ready = false;
    schedule();
  });
  document.addEventListener("yt-navigate-finish", () => {
    ready = true;
    route = location.pathname + location.search;
    schedule();
  });
  document.addEventListener(
    "play",
    () => {
      if (document.getElementById("focusup-gate")) {
        document.querySelectorAll("video,audio").forEach((m) => m.pause());
      }
    },
    true,
  );
  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      area === "local" &&
      (changes.activeProfileId || changes.youtube)
    ) {
      load();
    }
  });
  new MutationObserver(schedule).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href", "title", "aria-label", "video-id", "is-active"],
  });
  setInterval(schedule, 500);
  window.addEventListener("popstate", schedule);
  // Initial full navigation already belongs to this document.
  ready = true;
  route = location.pathname + location.search;
  load();
})();
