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
    if (!document.documentElement) {
      return;
    }
    let overlay = document.querySelector("#focusup-instagram-gate");
    document.documentElement.classList.toggle("focusup-instagram-gated", !!reason);
    if (!reason) {
      overlay?.remove();
      return;
    }
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "focusup-instagram-gate";
      overlay.setAttribute("role", "region");
      overlay.setAttribute("aria-label", "Blocked by your FocusUp settings");
      const panel = document.createElement("section"),
        heading = document.createElement("h1");
      const text = document.createElement("p"),
        home = document.createElement("a");
      heading.textContent = "FocusUp · Instagram";
      text.id = "focusup-instagram-reason";
      home.href = "https://www.instagram.com/";
      home.textContent = "Go to Instagram Home";
      panel.append(heading, text, home);
      overlay.append(panel);
      document.documentElement.append(overlay);
    }
    const text = `${reason}. You're using ${mode === "focus" ? "Focus Mode" : "Personal Mode"}. To change this, open FocusUp and choose Manage Instagram.`;
    const target = overlay.querySelector("#focusup-instagram-reason");
    if (target.textContent !== text) {
      target.textContent = text;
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
    // Direct Reel blocking and single-Reel visits use the ShortBlock scroll guard.
    if (type === "reels" && (config.reels === "limit" && config.reelLimit === 1)) reason = "";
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
