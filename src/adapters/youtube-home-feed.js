// Replaces YouTube recommendations with fresh videos from approved channels.
(() => {
  "use strict";
  const api = globalThis.FocusUpYouTubeFeed;

  function create() {
    const isTopFrame = window.top === window;
    let root;
    let host;
    let groups = [];
    let groupIndex = 0;
    let activeKey = "";
    let activeController;
    let sequence = 0;
    let blockedChannels = new Set();
    let studyHome = false;
    let status;
    let error;
    let retry;
    let navigation;
    let previous;
    let next;
    let range;
    let videos;

    function button(text, className) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = className;
      item.textContent = text;
      return item;
    }

    function ensureRoot(home) {
      if (!root) {
        root = document.createElement("section");
        root.id = "focusup-curated-home";
        root.setAttribute("aria-label", "Videos from approved channels");

        navigation = document.createElement("nav");
        navigation.className = "focusup-feed-navigation";
        navigation.setAttribute("aria-label", "Approved channel groups");
        previous = button("Previous group", "focusup-feed-page");
        previous.addEventListener("click", () => showGroup(groupIndex - 1));
        range = document.createElement("span");
        next = button("Next group", "focusup-feed-page");
        next.addEventListener("click", () => showGroup(groupIndex + 1));
        navigation.append(previous, range, next);

        status = document.createElement("p");
        status.className = "focusup-feed-status";
        status.setAttribute("role", "status");
        status.setAttribute("aria-live", "polite");
        error = document.createElement("p");
        error.className = "focusup-feed-error";
        error.setAttribute("role", "alert");
        error.hidden = true;
        retry = button("Try again", "focusup-feed-retry");
        retry.hidden = true;
        retry.addEventListener("click", () => showGroup(groupIndex));

        videos = document.createElement("div");
        videos.className = "focusup-feed-groups";
        root.append(navigation, status, error, retry, videos);
      }
      if (root.parentElement !== home) home.prepend(root);
      host = home;
      document.documentElement.classList.add("focusup-curated-home");
    }

    function syncNavigation() {
      const selected = groups[groupIndex] || [];
      range.textContent = groups.length > 1
        ? "Channel group " + (groupIndex + 1) + " of " + groups.length + " · " + selected.length + " channels"
        : selected.length + " approved channels";
      previous.hidden = groups.length < 2;
      next.hidden = groups.length < 2;
      navigation.hidden = groups.length < 2;
      previous.disabled = groupIndex <= 0;
      next.disabled = groupIndex >= groups.length - 1;
    }

    function makeCard(video, channel) {
      const item = document.createElement("li");
      item.className = "focusup-feed-card";
      item.dataset.feedCard = "";
      item.dataset.channel = channel;

      const link = document.createElement("a");
      link.className = "focusup-feed-link";
      link.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.id);
      link.setAttribute("aria-label", video.title + " — " + channel + (video.duration ? " — " + video.duration : ""));
      const thumbnail = document.createElement("span");
      thumbnail.className = "focusup-feed-thumbnail";
      const image = document.createElement("img");
      image.src = "https://i.ytimg.com/vi/" + encodeURIComponent(video.id) + "/mqdefault.jpg";
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      thumbnail.append(image);
      if (video.duration) {
        const duration = document.createElement("span");
        duration.className = "focusup-feed-duration";
        duration.textContent = video.duration;
        thumbnail.append(duration);
      }
      const title = document.createElement("span");
      title.className = "focusup-feed-title";
      title.textContent = video.title;
      link.append(thumbnail, title);
      const metadata = [video.views, video.published].filter(Boolean).join(" · ");
      if (metadata) {
        const details = document.createElement("span");
        details.className = "focusup-feed-meta";
        details.textContent = metadata;
        link.append(details);
      }
      item.append(link);
      return item;
    }

    function makeChannelGroup(result) {
      const group = document.createElement("section");
      group.className = "focusup-feed-channel-group";
      group.dataset.channelGroup = result.channel;
      const heading = document.createElement("h3");
      heading.className = "focusup-feed-channel-heading";
      const name = document.createElement("span");
      name.className = "focusup-feed-channel-name";
      name.textContent = result.name || result.channel;
      const handle = document.createElement("span");
      handle.className = "focusup-feed-channel-handle";
      handle.textContent = result.channel;
      heading.append(name);
      if (!studyHome && (result.name || "").toLowerCase() !== result.channel.toLowerCase()) heading.append(handle);

      const grid = document.createElement("ul");
      grid.className = "focusup-feed-grid";
      for (const video of result.videos) grid.append(makeCard(video, result.channel));
      group.append(heading, grid);
      return group;
    }

    function stop() {
      if (!activeKey && !root && !activeController) {
        document.documentElement.classList.remove("focusup-curated-home");
        return;
      }
      sequence++;
      activeController?.abort();
      activeController = undefined;
      activeKey = "";
      groups = [];
      groupIndex = 0;
      host = undefined;
      root?.remove();
      root = undefined;
      document.documentElement.classList.remove("focusup-curated-home");
    }

    async function loadStudyChannels(channels, signal) {
      const results = await Promise.allSettled(channels.map(async channel => {
        const [result] = await api.loadGroup([channel], { signal });
        return result;
      }));
      const verified = new Map(results.flatMap(result => result.status === "fulfilled" ? [[result.value.channel, result.value]] : []));
      return channels.flatMap(channel => {
        const fresh = verified.get(channel);
        if (fresh) return [fresh];
        const fallback = globalThis.FocusUpStudyVideo.featured(channel);
        return fallback ? [{ ...fallback, aliases: [channel] }] : [];
      });
    }

    async function loadGroup(index) {
      if (!root || index < 0 || index >= groups.length) return;
      groupIndex = index;
      const ticket = ++sequence;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      syncNavigation();
      videos.replaceChildren();
      error.hidden = true;
      retry.hidden = true;
      status.textContent = studyHome ? "Loading videos from Study Mode’s approved channels…"
        : "Loading the newest videos from your approved channels…";
      status.hidden = false;
      root.dataset.state = "loading";
      root.removeAttribute("data-error");
      root.setAttribute("aria-busy", "true");
      const started = performance.now();

      try {
        const results = studyHome ? await loadStudyChannels(groups[index], controller.signal)
          : await api.loadGroup(groups[index], { signal: controller.signal });
        if (ticket !== sequence) return;
        if (!studyHome && performance.now() - started > api.DEADLINE_MS) {
          throw new Error("The five-second deadline was reached.");
        }
        const visible = results.filter(result => !result.aliases.some(alias => blockedChannels.has(alias)));
        if (studyHome && !visible.length) throw new Error("No approved teaching channels were available.");
        const fragment = document.createDocumentFragment();
        for (const result of visible) fragment.append(makeChannelGroup(result));
        videos.replaceChildren(fragment);
        status.textContent = studyHome ? "" : visible.length
          ? "Loaded five videos from each of " + visible.length + " approved channels." +
            (visible.length < results.length ? " Blocked channels were left out." : "")
          : "Blocked channels take priority. No videos from this group are available.";
        status.hidden = visible.length > 0;
        root.dataset.state = "ready";
        root.dataset.elapsedMs = String(Math.round(performance.now() - started));
      } catch (cause) {
        if (ticket !== sequence || controller.signal.aborted) return;
        videos.replaceChildren();
        status.textContent = studyHome ? "Study videos couldn’t be loaded." : "Couldn't load the complete set. No partial videos are shown.";
        status.hidden = false;
        error.textContent = studyHome ? "Check your connection, then try again." : "Check your connection or approved channel list, then try again.";
        error.hidden = false;
        retry.hidden = false;
        root.dataset.state = "error";
        root.dataset.error = cause?.message || "Unknown load error.";
      } finally {
        if (ticket === sequence) {
          root.removeAttribute("aria-busy");
          activeController = undefined;
        }
      }
    }

    function showGroup(index) {
      loadGroup(index);
    }

    function update(config, rules, study = false) {
      const enabled = isTopFrame && location.pathname === "/" &&
        (study || (config.strictChannels && !config.hideHome && config.allowVideos));
      if (!enabled) {
        stop();
        return;
      }

      const home = document.querySelector(study
        ? 'ytd-browse[page-subtype="home"], ytm-browse-home, ytm-browse'
        : 'ytd-browse[page-subtype="home"], ytm-browse-home');
      if (!home) return;

      let allowed;
      let blocked;
      let nextGroups;
      try {
        blocked = new Set([...(config.blockedChannels || []), ...(rules.blockedChannels || [])]);
        const channels = study ? globalThis.FocusUpStudyVideo.approvedChannels : config.allowedChannels;
        allowed = api.normalizeChannels(channels || []).filter(channel => !blocked.has(channel));
        nextGroups = api.groups(allowed);
      } catch (cause) {
        ensureRoot(home);
        sequence++;
        activeController?.abort();
        activeController = undefined;
        activeKey = "invalid";
        groups = [];
        groupIndex = 0;
        videos.replaceChildren();
        error.hidden = true;
        retry.hidden = true;
        root.removeAttribute("aria-busy");
        syncNavigation();
        status.textContent = "Check the approved channel list in Manage YouTube.";
        status.hidden = false;
        root.dataset.state = "error";
        root.dataset.error = cause?.message || "Invalid channel list.";
        return;
      }

      ensureRoot(home);
      const key = JSON.stringify([study, allowed, [...blocked].sort()]);
      blockedChannels = blocked;
      if (key === activeKey) return;

      sequence++;
      activeController?.abort();
      activeController = undefined;
      activeKey = key;
      studyHome = study;
      groups = nextGroups;
      groupIndex = 0;
      syncNavigation();
      videos.replaceChildren();
      error.hidden = true;
      retry.hidden = true;
      root.removeAttribute("aria-busy");
      if (!groups.length) {
        status.hidden = false;
        status.textContent = config.allowedChannels?.length
          ? "Blocked channels take priority. No approved channels remain for Home."
          : "Add approved channels in Manage YouTube to fill Home.";
        root.dataset.state = "empty";
        return;
      }
      showGroup(0);
    }

    return { update };
  }

  globalThis.FocusUpYouTubeHomeFeed = Object.freeze({ create });
})();
