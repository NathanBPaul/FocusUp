(() => {
  const policy = globalThis.FocusUpStudyVideo;
  const screenId = "focusup-study-gate";
  const searchKey = "focusup-study-return";
  const checkMs = 2900; // Missing page details should fail within three seconds.
  const onlineMs = 5500; // Allow extra time for a cold connection, bounded from the original selection.

  function create() {
    let enabled;
    let mode;
    let online;
    let current;
    let previousUrl = "";
    let searchReturn = policy.searchDestination(location.href, location.origin);
    let timer;
    let checkStarted;
    let selection;
    const pausedByStudy = new Map();
    const readScripts = new WeakSet();
    let metadataTimer;
    const lastRendererText = new WeakMap();

    function documentMetadata(id, isShort) {
      if (!id) return null;
      // A full page can contain an exact player response. A reused SPA renderer must match the new video ID.
      for (const script of document.querySelectorAll("script:not([src])")) {
        if (readScripts.has(script) || !script.textContent) continue;
        readScripts.add(script);
        if (!script.textContent.includes("ytInitialPlayerResponse")) continue;
        const fields = policy.readPlayerResponse(script.textContent, id);
        if (fields) current.embedded = fields;
      }
      if (current.embedded) return current.embedded;
      const container = document.querySelector(isShort
        ? 'ytd-reel-video-renderer[is-active], ytm-reel-video-renderer[is-active]'
        : 'ytd-watch-flexy, ytm-watch');
      const matches = container?.getAttribute("video-id") === id;
      if (!matches) return null;
      const title = container.querySelector('#title h1, h1, h2, #video-title')?.textContent.trim() || "";
      const descriptionNode = container.querySelector('#description-inline-expander #attributed-snippet-text, #description-inline-expander #expanded, ytm-expandable-video-description-renderer')
        || container.querySelector('#description-inline-expander, #description');
      const description = descriptionNode?.textContent.trim() || "";
      const before = lastRendererText.get(container);
      if (before && before.id !== id && (title === before.title || (description && description === before.description))) return null;
      if (title) lastRendererText.set(container, { id, title, description });
      return title ? { title, description } : null;
    }

    function updateClasses() {
      const status = current?.status;
      document.documentElement?.classList.toggle("focusup-study-checking", status === "checking");
      document.documentElement?.classList.toggle("focusup-study-held", Boolean(status && status !== "allow"));
    }

    function clearCheck() {
      clearTimeout(timer);
      clearTimeout(metadataTimer);
      timer = undefined;
      current?.request?.abort();
      globalThis.FocusUpBlockScreen.remove(screenId);
    }

    function pause(media, url) {
      if (!media?.pause || media.paused) return;
      pausedByStudy.set(media, policy.videoId(url) || url.pathname);
      media.pause();
    }

    function stopPlayback(url) {
      document.querySelectorAll("video,audio").forEach(media => pause(media, url));
    }

    function resume(url) {
      const id = policy.videoId(url) || url.pathname;
      for (const [media, pausedId] of pausedByStudy) {
        const rendererId = media.closest?.("ytd-reel-video-renderer[video-id], ytm-reel-video-renderer[video-id]")?.getAttribute("video-id");
        if (id === pausedId && media.isConnected && (!rendererId || rendererId === id)) media.play()?.catch(() => {});
      }
      pausedByStudy.clear();
    }

    function destinationFor(url, id) {
      let search = selection?.id === id ? selection.search : searchReturn || policy.searchDestination(previousUrl || document.referrer, url.origin);
      try {
        if (!search) {
          const saved = JSON.parse(sessionStorage.getItem(searchKey));
          if (saved?.id === id) search = policy.searchDestination(saved.search, url.origin);
        }
        if (search) sessionStorage.setItem(searchKey, JSON.stringify({ id, search }));
      } catch { /* Search history may be unavailable in this tab. */ }
      return search;
    }

    function begin(url, id, search, retried = false) {
      clearCheck();
      const started = retried ? performance.now() : (selection?.id === id ? selection.started : checkStarted ?? performance.now());
      selection = undefined;
      checkStarted = undefined;
      current = { id, path: url.pathname, search, retried, status: "checking", started, deadline: started + checkMs };
      timer = setTimeout(refresh, Math.max(0, current.deadline - performance.now()));
      metadataTimer = setTimeout(refresh, 375);
    }

    function requestPublicDetails(url, check) {
      if (!check.id || check.request || performance.now() - check.started < 350) return;
      check.request = new AbortController();
      const watch = new URL("/watch", url.origin);
      watch.searchParams.set("v", check.id);
      // Shorts and reused watch renderers may omit the description from their DOM.
      fetch(watch, { credentials: "omit", signal: check.request.signal })
        .then(response => response.ok && new URL(response.url).origin === url.origin ? response.text() : "")
        .then(html => {
          if (current !== check || check.status !== "checking" || performance.now() >= check.deadline) return;
          const metadata = policy.readPlayerResponse(html.slice(0, 2_000_000), check.id);
          if (metadata) {
            check.embedded = metadata;
            refresh();
          }
        }).catch(() => {});
    }

    function showBlock(status, retry) {
      const check = current;
      check.status = status;
      clearCheck();
      updateClasses();
      const overlay = FocusUpBlockScreen.show({
        id: screenId,
        kicker: "YOUTUBE / STUDY",
        heading: status === "block" ? "This video is blocked in Study Mode"
          : status === "consent" ? "Turn on video checks"
          : status === "uncertain" ? "We couldn’t confirm this is a lesson" : "Video checks are unavailable",
        message: status === "consent" ? "Open Study settings in FocusUp to allow online checks."
          : status === "unconfigured" ? "Online checks aren’t connected in this version of FocusUp."
          : status === "unavailable" ? (retry ? "Check your connection and try again." : "Please try again later.")
          : "Choose another lesson to keep studying.",
        mode,
        messageId: "focusup-study-reason",
        onFinish: () => {
          if (current !== check) return;
          check.status = "leaving";
          location.replace(check.search || (window.top === window ? location.origin + "/" : "about:blank"));
        },
      });
      if (!retry) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "focusup-study-retry";
      button.textContent = "Try again";
      button.addEventListener("click", () => {
        if (current !== check) return;
        begin(new URL(location.href), check.id, check.search, true);
        refresh();
      }, { once: true });
      overlay.querySelector(".focusup-block-copy").append(button);
    }

    function refresh() {
      if (enabled === undefined || !document.documentElement) return;
      const url = new URL(location.href);
      if (!enabled || !policy.videoRoute(url.pathname)) {
        clearCheck();
        current = undefined;
        checkStarted = undefined;
        updateClasses();
        if (!enabled) resume(url);
        else pausedByStudy.clear();
        searchReturn = policy.searchDestination(url.href, url.origin);
        if (enabled && !searchReturn && previousUrl !== url.href && window.top === window) {
          selection = undefined;
          try { sessionStorage.removeItem(searchKey); } catch { /* This tab may have restricted storage. */ }
        }
        previousUrl = url.href;
        return;
      }
      const id = policy.videoId(url);
      if (!current || current.id !== id || (!id && current.path !== url.pathname)) {
        const search = destinationFor(url, id);
        searchReturn = search;
        begin(url, id, search);
        for (const [media, pausedId] of pausedByStudy) if (pausedId !== (id || url.pathname)) pausedByStudy.delete(media);
      }
      previousUrl = url.href;
      if (current.status === "allow") return;
      stopPlayback(url);
      if (current.status !== "checking") return;
      updateClasses();

      const check = current;
      if (!online) return showBlock("consent", false);
      if (performance.now() >= check.deadline) return showBlock("unavailable", !check.retried);
      if (check.pending) return;
      const metadata = documentMetadata(id, url.pathname.startsWith("/shorts"));
      if (!metadata || (!metadata.description && !check.embedded && performance.now() - check.started < 750)) {
        requestPublicDetails(url, check);
        return;
      }
      check.pending = true;
      check.deadline = check.started + onlineMs;
      clearTimeout(timer);
      timer = setTimeout(refresh, Math.max(0, check.deadline - performance.now()));
      chrome.runtime.sendMessage({
        type: "focusup-study-check", videoId: id, title: metadata.title, description: metadata.description,
      }).catch(() => null).then(response => {
        if (current !== check || check.status !== "checking" || !enabled) return;
        if (policy.videoId(new URL(location.href)) !== id || performance.now() >= check.deadline) return refresh();
        const latest = documentMetadata(id, url.pathname.startsWith("/shorts"));
        if (!latest || latest.title !== metadata.title || latest.description !== metadata.description) {
          check.pending = false;
          return refresh();
        }
        const decision = response?.decision;
        if (decision === "allow") {
          check.status = "allow";
          clearCheck();
          updateClasses();
          resume(url);
        } else if (["block", "uncertain", "consent", "unconfigured"].includes(decision)) {
          showBlock(decision, false);
        } else {
          showBlock("unavailable", !check.retried);
        }
      });
    }

    document.addEventListener("play", event => {
      if (enabled === false) return;
      const url = new URL(location.href);
      if (!policy.videoRoute(url.pathname)) return;
      const id = policy.videoId(url);
      const rendererId = event.target.closest?.('ytd-reel-video-renderer[video-id], ytm-reel-video-renderer[video-id]')?.getAttribute("video-id");
      if (current?.id === id && current?.status === "allow" && (!rendererId || rendererId === id)) return;
      if (!current || current.id !== id) checkStarted ??= performance.now();
      pause(event.target, url);
      refresh();
    }, true);

    function rememberSelection(event) {
      if (enabled === false) return;
      const url = new URL(location.href);
      const search = policy.searchDestination(url.href, url.origin);
      const link = event.target.closest?.("a[href]");
      if (!search || !link) return;
      const target = new URL(link.href, url);
      const id = target.origin === url.origin ? policy.videoId(target) : "";
      if (!id) return;
      selection = { id, search, started: performance.now() };
      if (enabled) {
        try { sessionStorage.setItem(searchKey, JSON.stringify({ id, search })); } catch {}
      }
    }
    document.addEventListener("click", rememberSelection, true);
    document.addEventListener("auxclick", rememberSelection, true);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
    window.navigation?.addEventListener("currententrychange", refresh);

    return {
      setSettings(nextEnabled, nextMode, nextOnline) {
        if (enabled !== nextEnabled || mode !== nextMode || online !== nextOnline) {
          clearCheck();
          current = undefined;
        }
        enabled = nextEnabled;
        mode = nextMode;
        online = nextOnline;
        refresh();
      },
      refresh,
    };
  }

  globalThis.FocusUpYouTubeStudy = Object.freeze({ create });
})();
