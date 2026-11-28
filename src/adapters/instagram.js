(() => {
  const api = globalThis.FocusUpInstagram;
  const visit = api.visitTracker();
  let config = api.defaults(),
    mode = "personal",
    loaded = false,
    queued = false,
    observing = false;
  let loadSequence = 0;
  const observer = new MutationObserver(schedule);

  function gate(reason) {
    if (!document.documentElement) return;
    document.documentElement.classList.toggle("focusup-instagram-gated", !!reason);
    if (!reason) { FocusUpBlockScreen.remove("focusup-instagram-gate"); return; }
    FocusUpBlockScreen.show({
      id: "focusup-instagram-gate",
      kicker: location.pathname.startsWith("/explore") ? "INSTAGRAM / EXPLORE BLOCKED" : "INSTAGRAM / REELS BLOCKED",
      heading: location.pathname.startsWith("/explore") ? "Nice try. Explore can wait." : "Naah, that's enough scrolling.",
      message: reason + ". Your " + (mode === "focus" ? "Focus Mode" : "Personal Mode") + " setting is doing its job.",
      mode,
      messageId: "focusup-instagram-reason",
      redirectText: "Teleporting back home in {seconds} seconds",
      onFinish: () => location.replace("/"),
    });
    document.querySelectorAll("video,audio").forEach(media => { if (!media.paused) media.pause(); });
  }
  function apply() {
    queued = false;
    if (!loaded || !document.documentElement) {
      return;
    }
    const path = location.pathname,
      type = api.route(path);
    if (type !== "reels") {
      visit.reset();
    }
    document.documentElement.classList.toggle(
      "focusup-instagram-feed",
      config.hideFeed && type === "home",
    );
    document.documentElement.classList.toggle("focusup-instagram-reels", config.reels === "block");
    const active = config.reels !== "allow" || config.blockExplore || config.hideFeed;
    if (active && !observing) {
      observer.observe(document, { childList: true, subtree: true });
      observing = true;
    } else if (!active && observing) {
      observer.disconnect();
      observing = false;
    }
    // Never scan or hide messaging content, even when other restrictions are enabled.
    if (type === "messages") {
      gate("");
      return;
    }
    let reason = api.reason(path, config);
    // The scroll guard owns direct Reel pages and the Reels tab.
    const guardedReel = /^\/reels?\/?$/i.test(path) ||
      /^\/(?:reels?\/[^/]+|[^/]+\/reel\/[^/]+)\/?$/i.test(path);
    if (type === "reels" && guardedReel &&
      (config.reels === "block" || (config.reels === "limit" && config.reelLimit === 1))) reason = "";
    if (!reason && type === "reels" && config.reels === "limit" && config.reelLimit > 1) {
      const candidate = path.match(/^\/(?:[a-z0-9_.]+\/)?reels?\/([\w-]+)\/?$/i)?.[1];
      const key = candidate && !["audio", "create"].includes(candidate) ? candidate : null;
      if (!key) {
        reason = "This Reel can't be identified. Open an individual Reel to use your viewing limit";
      } else if (!visit.allows(key, config.reelLimit)) {
        reason = `You've reached your limit of ${config.reelLimit} ${config.reelLimit === 1 ? "Reel" : "Reels"} for this visit`;
      }
    }
    gate(reason);
  }
  function schedule() {
    if (queued) {
      return;
    }
    queued = true;
    setTimeout(apply, 120);
  }
  async function load() {
    const sequence = ++loadSequence;
    try {
      const stored = await chrome.storage.local.get([
        "activeProfileId",
        "instagram",
      ]);
      if (sequence !== loadSequence) {
        return;
      }
      const nextMode = stored.activeProfileId === "focus" ? "focus" : "personal";
      const raw = stored.instagram?.[nextMode];
      const next = api.normalize(Number.isInteger(raw?.reelLimit) && raw.reelLimit > 10 && raw.reelLimit <= 20
        ? { ...raw, reelLimit: 10 } : raw);
      if (nextMode !== mode || next.reels !== config.reels || next.reelLimit !== config.reelLimit) {
        visit.reset();
      }
      mode = nextMode;
      config = next;
      loaded = true;
      schedule();
    } catch {
      gate("Your Instagram settings couldn't be loaded. Please reload this tab");
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      area === "local" &&
      (changes.activeProfileId || changes.instagram)
    ) {
      load();
    }
  });
  document.addEventListener(
    "play",
    (event) => {
      if (document.querySelector("#focusup-instagram-gate")) {
        event.target.pause?.();
      }
    },
    true,
  );
  window.addEventListener("popstate", schedule);
  // Route fallback for Instagram's client-side navigation; DOM work is coalesced separately.
  setInterval(schedule, 750);
  load();
})();
