(() => {
  "use strict";

  const LOCK_KEY = "__focusup_shorts_guard_lock_until";
  const COOLDOWN_MS = 10000;
  const OVERLAY_ID = "focusup-shorts-cooldown";

  let mode = "allow";
  let profile;
  let firstShort = "";
  let redirecting = false;
  let lockTimer = null;
  let touchStart = null;
  const isShortsPage = () => /^\/shorts(?:\/|$)/.test(location.pathname);

  let memoryLock = 0;
  function lockUntil() {
    try {
      return Number(sessionStorage.getItem(LOCK_KEY)) || memoryLock;
    } catch {
      return memoryLock;
    }
  }

  function saveLock(until) {
    memoryLock = until;
    try {
      if (until) sessionStorage.setItem(LOCK_KEY, String(until));
      else sessionStorage.removeItem(LOCK_KEY);
    } catch {
      // A restricted storage context can still use the current document's timer.
    }
  }

  const isLocked = () => lockUntil() > Date.now();

  function removeOverlay() {
    if (lockTimer) clearInterval(lockTimer);

    lockTimer = null;
    document.getElementById(OVERLAY_ID)?.remove();
  }

  function updateCountdown() {
    const countdown = document.getElementById("focusup-short-countdown");

    const seconds = Math.max(
      0,
      Math.ceil((lockUntil() - Date.now()) / 1000)
    );

    if (countdown && countdown.textContent !== String(seconds)) countdown.textContent = String(seconds);

    if (seconds === 0) {
      saveLock(0);
      removeOverlay();
    }
  }

  function showOverlay() {
    if (!isLocked() || !document.documentElement) return;
    document.querySelectorAll("video,audio").forEach(media => { if (!media.paused) media.pause(); });

    if (!document.getElementById(OVERLAY_ID)) {
      const overlay = document.createElement("div");
      overlay.id = OVERLAY_ID;
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");

      const panel = document.createElement("div");
      panel.className = "focusup-short-panel";

      const heading = document.createElement("h1");
      heading.className = "focusup-short-heading";
      heading.textContent = "Take a short break";

      const message = document.createElement("p");
      message.className = "focusup-short-message";
      message.textContent =
        "FocusUp has paused Shorts scrolling for 10 seconds. You can continue on YouTube Home when the countdown ends.";

      const countdown = document.createElement("div");
      countdown.className = "focusup-short-countdown";
      countdown.id = "focusup-short-countdown";
      countdown.setAttribute("aria-live", "assertive");

      panel.append(heading, message, countdown);
      overlay.append(panel);
      document.documentElement.append(overlay);
    }

    updateCountdown();

    if (!lockTimer) {
      lockTimer = setInterval(updateCountdown, 100);
    }
  }

  function triggerCooldown() {
    if (!isLocked()) saveLock(Date.now() + COOLDOWN_MS);
    showOverlay();
    if (isShortsPage() && !redirecting) {
      redirecting = true;
      location.replace(location.origin + "/");
    }
  }

  function apply(shorts, activeProfile) {
    if (profile && (profile !== activeProfile || mode !== shorts)) {
      saveLock(0);
      removeOverlay();
      firstShort = "";
      touchStart = null;
    }
    profile = activeProfile;
    mode = shorts;
    if (!document.documentElement) return;
    document.documentElement.classList.toggle("focusup-short-hide-entry", mode !== "allow");
    document.documentElement.classList.toggle("focusup-short-hide-shorts", mode === "block");

    if (mode === "allow") {
      if (lockUntil()) saveLock(0);
      removeOverlay();
      return;
    }
    if (!isShortsPage()) {
      firstShort = "";
      redirecting = false;
    }
    const shortId = location.pathname.match(/^\/shorts\/([^/]+)/)?.[1];
    const advanced = mode === "first" && firstShort && shortId && shortId !== firstShort;
    if (isShortsPage() && (mode === "block" || advanced || isLocked())) {
      triggerCooldown();
    } else {
      if (mode === "first" && shortId) firstShort = shortId;
      if (isLocked() && !document.getElementById(OVERLAY_ID)) showOverlay();
    }
  }

  function onWheel(event) {
    if (mode !== "first" || !isShortsPage() || isLocked()) return;

    if (event.deltaY > 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      triggerCooldown();
    }
  }

  function onKeyDown(event) {
    if (mode !== "first" || !isShortsPage() || isLocked()) return;
    if (event.target?.closest?.("input, textarea, [contenteditable=true]")) return;

    if (["ArrowDown", "PageDown", "End"].includes(event.key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      triggerCooldown();
    }
  }

  function onTouchStart(event) {
    if (!isShortsPage() || !event.touches.length) return;

    touchStart = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY
    };
  }

  function onTouchEnd(event) {
    if (mode !== "first" || !isShortsPage() || !touchStart) return;

    const touch = event.changedTouches[0];
    if (!touch) return;

    const dy = touch.clientY - touchStart.y;
    const dx = touch.clientX - touchStart.x;
    touchStart = null;

    if (dy < -60 && Math.abs(dy) > Math.abs(dx) * 1.2) {
      event.preventDefault();
      event.stopImmediatePropagation();
      triggerCooldown();
    }
  }

  function blockDuringCooldown(event) {
    if (!isLocked()) return;

    event.preventDefault();
    event.stopImmediatePropagation();
  }

  // ShortBlock intercepts forward input before the site can move the player.
  const capture = { capture: true, passive: false };
  for (const type of ["click", "pointerdown", "mousedown", "keydown", "keyup", "wheel", "touchmove", "touchend", "contextmenu"]) {
    document.addEventListener(type, blockDuringCooldown, capture);
  }
  document.addEventListener("wheel", onWheel, capture);
  document.addEventListener("keydown", onKeyDown, capture);
  document.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
  document.addEventListener("touchend", onTouchEnd, capture);
  document.addEventListener("touchcancel", () => { touchStart = null; }, true);
  document.addEventListener("click", event => {
    if (mode !== "first" || !isShortsPage()) return;
    if (!event.target?.closest?.("#navigation-button-down, #next-button, button[aria-label='Next video']")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    triggerCooldown();
  }, capture);
  document.addEventListener("play", event => {
    if (mode !== "allow" && isLocked()) event.target.pause?.();
  }, true);

  globalThis.FocusUpShortsGuard = Object.freeze({ apply });
})();
