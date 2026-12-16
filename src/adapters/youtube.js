(() => {
  const api = globalThis.FocusUpYouTube;
  const shortsGuard = globalThis.FocusUpShortsGuard;
  const creators = globalThis.FocusUpYouTubeCreators;
  const resolver = creators?.create(schedule);
  const homeFeed = globalThis.FocusUpYouTubeHomeFeed?.create();
  const studyGate = globalThis.FocusUpYouTubeStudy?.create();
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
  let study = false;
  let studyApprovals;
  let route = "",
    ready = false,
    loadSequence = 0;
  let checkingSince = 0;
  let redirectingFrom = "";
  const classes = {
    hideRelated: "focusup-related",
    hideComments: "focusup-comments",
  };
  function creatorIds(links) {
    return [...new Set([...links].flatMap(link => {
      try {
        const id = creators ? creators.identity(link.href) : api.channel(link.href);
        return id ? [id] : [];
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
      const videoId = watch?.getAttribute("video-id");
      if (videoId && videoId !== new URLSearchParams(location.search).get("v")) {
        return [];
      }
      const owner = document.querySelector("ytd-watch-metadata #owner, ytd-watch-flexy #owner, ytd-watch-metadata ytd-video-owner-renderer, ytm-slim-owner-renderer, ytm-video-owner-renderer");
      if (!owner) return [];
      return creatorIds(owner.querySelectorAll("a[href]"));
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
    const rules = resolver?.rules(config) || config;
    const filter = rules.strictChannels || rules.blockedChannels.length;
    const cards = filter ? videoCards : ".focusup-channel-hidden";
    document.querySelectorAll(cards).forEach(card => {
      const ids = filter ? creatorIds(card.querySelectorAll(creatorLinks)) : [];
      const blocked = ids.some(id => rules.blockedChannels.includes(id));
      const notAllowed = rules.strictChannels && !ids.some(id => rules.allowedChannels.includes(id));
      card.classList.toggle("focusup-channel-hidden", blocked || notAllowed);
    });
    updateShortsShelves(filter);
    updateDuplicateCards(filter);
  }

  function updateDuplicateCards(channelFilter) {
    const hidden = new Set(), seen = new Set();
    if (channelFilter && location.pathname === "/") {
      const feed = document.querySelector('ytd-browse[page-subtype="home"], ytm-browse-home') || document;
      feed.querySelectorAll(videoCards).forEach(card => {
        // A rich item can contain another matching renderer for the same card.
        if (card.parentElement?.closest(videoCards) || card.closest("[hidden], .focusup-channel-hidden, .focusup-shorts-shelf")) return;
        let id = "";
        for (const link of card.querySelectorAll("a[href]")) {
          try {
            const url = new URL(link.href, location.origin);
            if (!["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) continue;
            if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
            else id = url.pathname.match(/^\/shorts\/([^/]+)/)?.[1] || "";
          } catch {}
          if (id) break;
        }
        if (!id) return;
        if (seen.has(id)) hidden.add(card);
        else seen.add(id);
      });
    }
    document.querySelectorAll(".focusup-duplicate-hidden").forEach(card => {
      if (!hidden.has(card)) card.classList.remove("focusup-duplicate-hidden");
    });
    hidden.forEach(card => card.classList.add("focusup-duplicate-hidden"));
  }

  function updateShortsShelves(channelFilter) {
    const shelves = "ytd-rich-section-renderer, ytd-rich-shelf-renderer, ytd-reel-shelf-renderer, ytd-shelf-renderer, grid-shelf-view-model, ytm-reel-shelf-renderer";
    const hidden = new Set();
    document.querySelectorAll(
      "#rich-shelf-header #title, #title, .yt-shelf-header-layout__title, .yt-shelf-header-layout-wiz__title, " +
      ".ytShelfHeaderLayoutTitle, yt-shelf-header-layout span, yt-section-header-view-model span, h2, [role='heading']"
    ).forEach(heading => {
      if (heading.textContent.trim() !== "Shorts") return;
      const shelf = heading.closest(shelves) || heading.closest("yt-shelf-header-layout, yt-section-header-view-model");
      if (!shelf) return;
      const cards = [...shelf.querySelectorAll(videoCards)];
      const empty = channelFilter && cards.every(card => card.closest(".focusup-channel-hidden"));
      if (config.shorts !== "allow" || empty) {
        hidden.add(shelf);
        const section = shelf.closest("ytd-rich-section-renderer");
        if (section) hidden.add(section);
      }
    });
    document.querySelectorAll(".focusup-shorts-shelf").forEach(shelf => {
      if (!hidden.has(shelf)) shelf.classList.remove("focusup-shorts-shelf");
    });
    hidden.forEach(shelf => shelf.classList.add("focusup-shorts-shelf"));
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

  function gate(reason, checking = false) {
    const page = location.pathname + location.search;
    if (redirectingFrom && redirectingFrom !== page) redirectingFrom = "";
    document.documentElement.classList.toggle("focusup-gated", !!reason);
    document.documentElement.classList.toggle("focusup-checking", checking);
    if (redirectingFrom === page) {
      // The old page can keep updating while Home is loading. Never start a
      // second countdown (and tab lock) after this page's countdown finished.
      FocusUpBlockScreen.remove("focusup-gate");
      document.querySelectorAll("video,audio").forEach(media => { if (!media.paused) media.pause(); });
      return;
    }
    if (checking) {
      FocusUpBlockScreen.remove("focusup-gate");
      document.querySelectorAll("video,audio").forEach(media => { if (!media.paused) media.pause(); });
      return;
    }
    if (!reason) { FocusUpBlockScreen.remove("focusup-gate"); return; }
    FocusUpBlockScreen.show({
      id: "focusup-gate",
      kicker: "YOUTUBE / VIDEO BLOCKED",
      heading: "Naah, we don't do that here.",
      message: reason + ". Your " + (mode === "focus" ? "Focus Mode" : "Personal Mode") + " setting is doing its job.",
      mode,
      messageId: "focusup-reason",
      redirectText: "Heading back in {seconds} seconds",
      onFinish: () => {
        redirectingFrom = location.pathname + location.search;
        location.replace(location.origin + "/");
      },
    });
    document.querySelectorAll("video,audio").forEach(media => { if (!media.paused) media.pause(); });
  }
  function apply() {
    queued = false;
    if (!loaded || !document.documentElement) {
      return;
    }
    const key = location.pathname + location.search;
    if (key !== route) {
      route = key;
      checkingSince = 0;
      // The watch renderer's video ID also protects history transitions without YouTube events.
      ready = true;
    }
    const studySearch = study && location.pathname === "/results";
    document.documentElement.classList.toggle("focusup-study-home", study && location.pathname === "/");
    for (const [key, cls] of Object.entries(classes)) {
      document.documentElement.classList.toggle(cls, config[key] && !studySearch);
    }
    document.documentElement.classList.toggle("focusup-home", config.hideHome && location.pathname === "/");
    const rules = resolver?.rules(config) || config;
    document.documentElement.classList.toggle("focusup-sidebar", config.hideSidebar && !studySearch);
    if (studySearch) {
      for (const cls of ["focusup-sidebar-hidden", "focusup-channel-hidden", "focusup-duplicate-hidden", "focusup-shorts-shelf"]) {
        document.querySelectorAll(`.${cls}`).forEach(element => element.classList.remove(cls));
      }
    } else {
      updateSidebar();
      updateCards();
    }
    homeFeed?.update(config, rules, study);
    document.documentElement.classList.toggle("focusup-shorts", config.shorts !== "allow" && !studySearch);
    syncAutoplay();
    shortsGuard.apply(study ? "allow" : config.shorts, mode);
    studyGate?.setSettings(study, mode, {
      allowVideos: rules.allowVideos,
      blockedChannels: rules.blockedChannels,
      pendingChannels: !!resolver?.pending(config),
    }, config, studyApprovals);
    studyApprovals = undefined;
    if (study && (studySearch || globalThis.FocusUpStudyVideo.videoRoute(location.pathname))) {
      gate("");
      return;
    }
    const channelRulesEnabled = config.strictChannels || config.blockedChannels.length;
    const ids = channelRulesEnabled && (ready || !document.querySelector("ytd-app")) ? identities() : [];
    // The Shorts guard owns the redirect and cooldown. Other playback rules use the gate.
    const shortsBlocked = /^\/shorts(?:\/|$)/.test(location.pathname) && config.shorts === "block";
    const reason = shortsBlocked ? "" : api.reason(location.pathname, rules, ids);
    const channelRestricted = /^\/(?:watch|shorts|embed|live|@[^/]+|channel\/[^/]+)(?:\/|$)/.test(location.pathname);
    const knownBlocked = ids.some(id => rules.blockedChannels.includes(id));
    const needsCreator = channelRestricted && channelRulesEnabled && !shortsBlocked && !knownBlocked &&
      (config.allowVideos || !/^\/(?:watch|shorts|embed|live)(?:\/|$)/.test(location.pathname)) &&
      (!ready || !ids.length || ((reason || config.blockedChannels.length) && resolver?.pending(config)));
    if (needsCreator) {
      checkingSince ||= Date.now();
      // Pause immediately, but don't start a redirect countdown while metadata loads.
      if (Date.now() - checkingSince < 6000) { gate("Checking the video's channel", true); return; }
    } else checkingSince = 0;
    gate(reason);
  }
  function schedule() {
    if (queued) {
      return;
    }
    queued = true;
    setTimeout(apply, 100);
  }
  function prepareCreators() {
    resolver?.prepare(config);
  }
  async function load() {
    const sequence = ++loadSequence;
    try {
      const stored = await chrome.storage.local.get([
        "activeProfileId",
        "youtube",
        "studyApprovalsV1",
      ]);
      if (sequence !== loadSequence) {
        return;
      }
      const nextMode = ["focus", "study"].includes(stored.activeProfileId) ? stored.activeProfileId : "personal";
      mode = nextMode;
      study = mode === "study";
      config = study ? api.defaults() : api.readStored(stored.youtube?.[mode]);
      studyApprovals = stored.studyApprovalsV1;
      if (study) {
        Object.assign(config, { shorts: "block", hideRelated: true, hideComments: true });
      }
      prepareCreators();
      checkingSince = 0;
      loaded = true;
      schedule();
    } catch {
      if (sequence !== loadSequence || !document.documentElement) return;
      gate("Your YouTube settings couldn't be loaded. Please reload this tab");
    }
  }
  document.addEventListener("yt-navigate-start", () => {
    ready = false;
    checkingSince = 0;
    schedule();
  });
  document.addEventListener("yt-navigate-finish", () => {
    ready = true;
    route = location.pathname + location.search;
    studyGate?.refresh();
    schedule();
  });
  document.addEventListener(
    "play",
    () => {
      if (document.documentElement.classList.contains("focusup-gated")) {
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
