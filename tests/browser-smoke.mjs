import { spawn } from "node:child_process";
import { mkdtemp, readFile, mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { testInstagram } from "./instagram-browser.mjs";
import { testSettings } from "./settings-browser.mjs";
import { testPopup } from "./popup-browser.mjs";
import { testReload } from "./reload-browser.mjs";
import { testYouTubeHome } from "./youtube-home-browser.mjs";
import { testWebsiteBlocking } from "./website-blocking-browser.mjs";
import { testStudy } from "./study-browser.mjs";
const root = process.cwd();
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let eventHandler = () => {};
const runtimeErrors = [];
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const profile = await mkdtemp(join(tmpdir(), "focusup-browser-"));
const browser = spawn(
  process.env.FOCUSUP_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  [
    "--headless=new",
    "--disable-gpu",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    "--user-data-dir=" + profile,
    "--disable-extensions-except=" + root,
    "--load-extension=" + root,
    "about:blank",
  ],
  { windowsHide: true, stdio: "ignore" },
);
let ws;
try {
  let info;
  for (let i = 0; i < 80; i++) {
    try {
      const port = (await readFile(profile + "/DevToolsActivePort", "utf8")).split("\n")[0];
      info = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json();
      break;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(info, "Browser debugging endpoint unavailable");
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  let sequence = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (!msg.id) {
      if (msg.method === "Runtime.exceptionThrown") runtimeErrors.push(msg.params.exceptionDetails);
      eventHandler(msg);
    }
    if (msg.id) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (!msg.error && msg.result?.sessionId) {
        call("Runtime.enable", {}, msg.result.sessionId).then(() => p.resolve(msg.result), p.reject);
      } else {
        msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
      }
    }
  };
  function call(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
      setTimeout(() => {
        if (pending.delete(id)) {
          reject(new Error("Timeout " + method));
        }
      }, 10000).unref();
    });
  }
  let worker;
  for (let i = 0; i < 40; i++) {
    const { targetInfos } = await call("Target.getTargets");
    worker = targetInfos.find(
      (t) => t.type === "service_worker" && t.url.includes("/src/background.js"),
    );
    if (worker) {
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(worker, "Extension service worker did not load");
  const { sessionId: workerSession } = await call("Target.attachToTarget", {
    targetId: worker.targetId,
    flatten: true,
  });
  const extension = worker.url.split("/").slice(0, 3).join("/");
  const { targetId: popupId } = await call("Target.createTarget", {
    url: extension + "/popup/popup.html",
  });
  const { sessionId: popup } = await call("Target.attachToTarget", {
    targetId: popupId,
    flatten: true,
  });
  async function evaluate(session, expression) {
    const result = await call(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true },
      session,
    );
    if (result.exceptionDetails) {
      throw new Error(JSON.stringify(result.exceptionDetails));
    }
    return result.result.value;
  }
  for (let i = 0; i < 40; i++) {
    if (
      await evaluate(
        popup,
        "document.querySelector('#status')?.dataset.state === 'ready'",
      )
    ) {
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  async function settings(action, values = {}) {
    const result = await evaluate(
      popup,
      "chrome.runtime.sendMessage(" +
        JSON.stringify({ type: "focusup-settings", action, ...values }) +
        ")",
    );
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.settings;
  }
  await testPopup({ call, evaluate, settings, delay, popup, extension });
  const websiteOnly = process.argv.includes("--website-only");
  const studyOnly = process.argv.includes("--study-only");
  if (studyOnly) {
    await testStudy({ call, evaluate, settings, delay, extension, popup, workerSession, setEventHandler: handler => { eventHandler = handler; } });
  }
  if (websiteOnly) {
    await testWebsiteBlocking({ call, evaluate, settings, delay, extension, popup });
  }
  if (process.argv.includes("--reload-only")) {
    await testReload({ call, evaluate, delay, workerSession, extension, setEventHandler: handler => { eventHandler = handler; } });
  }
  if (process.argv.includes("--home-only")) {
    await testYouTubeHome({call, evaluate, delay, popup, settings, setEventHandler: handler => { eventHandler = handler; }});
  }
  if (!studyOnly && !websiteOnly && !process.argv.includes("--settings-only") && !process.argv.includes("--reload-only") && !process.argv.includes("--home-only")) {
    await settings("mode", { profileId: "focus" });
    await settings("add", { profileId: "focus", domain: "example.com" });
    const rules = await evaluate(workerSession, "chrome.declarativeNetRequest.getDynamicRules()");
    assert.deepEqual(rules[0].condition.requestDomains, ["example.com"]);
    async function navigate(url) {
      const { targetId } = await call("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
      await call("Page.enable", {}, sessionId);
      await call("Page.navigate", { url }, sessionId);
      let location = "";
      for (let i = 0; i < 60; i++) {
        location = await evaluate(sessionId, "location.href");
        if (location.includes("/blocked/blocked.html")) {
          break;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      return { sessionId, location };
    }
    let firstBlocked;
    for (const domain of ["example.com", "www.example.com"]) {
      const page = await navigate("https://" + domain);
      assert.ok(page.location.includes("/blocked/blocked.html"), page.location);
      await new Promise((r) => setTimeout(r, 500));
      assert.match(
        await evaluate(page.sessionId, "document.querySelector('#reason').textContent"),
        /Focus Mode/,
      );
      if (!firstBlocked) firstBlocked = page;
    }
    const siteNumbers = () => evaluate(firstBlocked.sessionId, "(() => { const screen = document.querySelector('#focusup-site-gate'); return [screen.querySelector('.focusup-block-number').textContent, screen.querySelector('.focusup-block-number').getAttribute('aria-label').split(' ')[0]]; })()");
    const siteFirst = await siteNumbers();
    assert.ok(siteFirst.every(value => value === siteFirst[0]), JSON.stringify(siteFirst));
    if (process.argv.includes("--capture")) {
      await mkdir(root + "/.test-captures", { recursive: true });
      await call("Emulation.setDeviceMetricsOverride", { width: 1812, height: 825, deviceScaleFactor: 1, mobile: false }, firstBlocked.sessionId);
      const shot = await call("Page.captureScreenshot", { format: "png" }, firstBlocked.sessionId);
      await writeFile(root + "/.test-captures/implemented-block-screen.png", Buffer.from(shot.data, "base64"));
    }
    await delay(1100);
    const siteNext = await siteNumbers();
    assert.ok(siteNext.every(value => value === siteNext[0]), JSON.stringify(siteNext));
    assert.ok(Number(siteNext[0]) < Number(siteFirst[0]));
    await delay(9000);
    const destination = await evaluate(firstBlocked.sessionId, "location.href");
    // Edge can resolve its new-tab page to its hosted start page.
    assert.match(destination, /^(?:(?:chrome|brave|edge):\/\/newtab\/|https:\/\/ntp\.msn\.com\/edge\/ntp(?:\?|$))/, destination);
    await settings("mode", { profileId: "personal" });
    assert.deepEqual(
      await evaluate(workerSession, "chrome.declarativeNetRequest.getDynamicRules()"),
      [],
    );
    await settings("add", { profileId: "personal", domain: "other.com" });
    await settings("mode", { profileId: "focus" });
    const lists = (await settings("get")).blockedDomains;
    assert.deepEqual(lists.focus, ["example.com"]);
    assert.deepEqual(lists.personal, ["other.com"]);
    await settings("remove", { profileId: "focus", domain: "example.com" });
    assert.deepEqual(
      await evaluate(workerSession, "chrome.declarativeNetRequest.getDynamicRules()"),
      [],
    );

    // Exercise the real extension adapter on controlled YouTube DOM responses.
    const fixture =
      '<!doctype html><html><body><ytd-app><ytd-masthead><button id="guide-button">Menu</button><input id="search" aria-label="Search"></ytd-masthead><div id="guide"><ytd-guide-entry-renderer id="short-row"><yt-formatted-string class="title">Shorts</yt-formatted-string></ytd-guide-entry-renderer><ytd-mini-guide-entry-renderer id="mini-short-row"><a href="https://www.youtube.com/shorts/">Shorts</a></ytd-mini-guide-entry-renderer><ytd-guide-entry-renderer id="sub-row"><a href="/feed/subscriptions">Subscriptions</a></ytd-guide-entry-renderer><ytd-guide-entry-renderer id="gaming-row"><a href="/gaming">Gaming</a></ytd-guide-entry-renderer><ytd-guide-entry-renderer id="trending-row"><a href="/feed/trending">Trending</a></ytd-guide-entry-renderer><ytd-guide-entry-renderer id="home-row"><a href="/">Home</a></ytd-guide-entry-renderer></div><div id="mini-guide">Mini navigation</div><ytd-page-manager id="page-manager"><ytd-browse page-subtype="home"><ytd-feed-filter-chip-bar-renderer id="topics">Gaming</ytd-feed-filter-chip-bar-renderer><ytd-rich-grid-renderer id="home-grid"><ytd-rich-item-renderer id="short-card"><a href="/shorts/first">Short</a></ytd-rich-item-renderer><ytd-rich-item-renderer id="video-card"><a href="/watch?v=one">Video</a><yt-content-metadata-view-model><a href="/@study">Study</a></yt-content-metadata-view-model></ytd-rich-item-renderer></ytd-rich-grid-renderer></ytd-browse></ytd-page-manager><ytd-watch-flexy video-id="one"><ytd-watch-metadata><div id="owner"><ytd-channel-name><a href="/@study">Study</a></ytd-channel-name></div></ytd-watch-metadata><ytd-comments id="comments">Comments</ytd-comments></ytd-watch-flexy><ytd-reel-player-overlay-renderer><button id="comments-button">Comments</button></ytd-reel-player-overlay-renderer><ytd-engagement-panel-section-list-renderer id="shorts-comments-panel" target-id="engagement-panel-comments-section">Shorts comments</ytd-engagement-panel-section-list-renderer><ytm-comment-section-renderer id="mobile-comments">Mobile comments</ytm-comment-section-renderer><div id="related">Related</div><button id="autoplay" class="ytp-autonav-toggle" aria-label="Autoplay is on"><div class="ytp-autonav-toggle-button" aria-checked="true"></div></button><video></video></ytd-app></body></html>';
    const { targetId: ytId } = await call("Target.createTarget", { url: "about:blank" });
    const { sessionId: yt } = await call("Target.attachToTarget", {
      targetId: ytId,
      flatten: true,
    });
    eventHandler = (msg) => {
      if (msg.method === "Fetch.requestPaused") {
        const requestPath = new URL(msg.params.request.url).pathname;
        const channelId = "UC1ZBQ-F-yktYD4m5AzM6pww";
        const channelFixture = '<link rel="canonical" href="https://www.youtube.com/channel/' + channelId + '"><script>var ytInitialData = ' + JSON.stringify({ metadata: { channelMetadataRenderer: { externalId: channelId, vanityChannelUrl: "https://www.youtube.com/@MustardChannel", ownerUrls: ["https://www.youtube.com/@MustardChannel"] } }, contents: { channelId: "UCi4jNMmIABm_4Vm3Ip1zDJQ" } }) + '</script>';
        const body = ["/@mustardchannel", "/channel/" + channelId].includes(requestPath) ? channelFixture : fixture;
        call(
          "Fetch.fulfillRequest",
          {
            requestId: msg.params.requestId,
            responseCode: 200,
            responseHeaders: [{ name: "Content-Type", value: "text/html" }],
            body: Buffer.from(body).toString("base64"),
          },
          msg.sessionId,
        ).catch(console.error);
      }
    };
    await call(
      "Fetch.enable",
      {
        patterns: [
          {
            urlPattern: "https://www.youtube.com/*",
            requestStage: "Request",
          },
        ],
      },
      yt,
    );
    await call("Page.navigate", { url: "https://www.youtube.com/watch?v=one" }, yt);
    await delay(1000);
    async function config(values) {
      await settings("youtube", { profileId: "focus", config: values });
      await delay(700);
    }
    const reason = () =>
      evaluate(yt, "document.querySelector('#focusup-reason')?.textContent || ''");
    const visible = id => evaluate(yt, "getComputedStyle(document.getElementById(" + JSON.stringify(id) + ")).display !== 'none'");
    const shortsCooldown = () => evaluate(yt, "!!document.querySelector('#focusup-shorts-cooldown')");
    const countdown = id => evaluate(yt, "(() => { const screen = document.getElementById(" + JSON.stringify(id) + "); if (!screen) return null; return [screen.querySelector('.focusup-block-number').textContent, screen.querySelector('.focusup-block-number').getAttribute('aria-label').split(' ')[0]]; })()");
    // Empty shelves retain their headings after channel filtering hides their cards.
    await evaluate(yt, `document.querySelector('#home-grid').insertAdjacentHTML('beforeend',
      '<ytd-rich-section-renderer id="short-section"><grid-shelf-view-model id="empty-short-shelf"><h2>Shorts</h2></grid-shelf-view-model></ytd-rich-section-renderer>' +
      '<ytd-rich-section-renderer id="modern-short-section"><yt-shelf-header-layout><span class="yt-shelf-header-layout-wiz__title">Shorts</span></yt-shelf-header-layout></ytd-rich-section-renderer>' +
      '<grid-shelf-view-model id="short-shelf"><span role="heading">Short videos</span><yt-shorts-lockup-view-model><a href="/shorts/example">Short</a></yt-shorts-lockup-view-model></grid-shelf-view-model>' +
      '<grid-shelf-view-model id="mixed-shelf"><a href="/shorts/example">Short</a><a href="/watch?v=regular">Regular video</a></grid-shelf-view-model>' +
      '<grid-shelf-view-model id="regular-shelf"><span role="heading">Videos</span><a href="/watch?v=regular">Regular video</a></grid-shelf-view-model>')`);
    await config({ shorts: "block", strictChannels: true, allowedChannels: ["@study"] });
    for (const id of ["empty-short-shelf", "short-section", "short-shelf", "modern-short-section"]) {
      assert.equal(await visible(id), false, id + " is hidden with its heading");
    }
    for (const id of ["mixed-shelf", "regular-shelf"]) {
      assert.equal(await visible(id), true, id + " stays available");
    }
    await config({ shorts: "allow" });
    for (const id of ["empty-short-shelf", "short-section", "short-shelf", "modern-short-section"]) {
      assert.equal(await visible(id), true, id + " returns when Shorts are allowed");
    }
    await config({ shorts: "first" });
    for (const id of ["empty-short-shelf", "short-section", "short-shelf", "modern-short-section"]) {
      assert.equal(await visible(id), false, id + " is hidden in single-Short mode too");
    }
    assert.equal(await visible("video-card"), true);
    await config({ shorts: "allow", strictChannels: true, allowedChannels: ["@study"] });
    assert.equal(await visible("modern-short-section"), false, "channel filtering removes an empty Shorts banner");
    await config({ shorts: "allow" });
    assert.equal(await visible("modern-short-section"), true, "empty banner cleanup is reversible");
    await config({ hideSidebar: true });
    assert.equal(await visible("guide"), false);
    assert.equal(await visible("mini-guide"), false);
    assert.equal(await visible("gaming-row"), false);
    assert.equal(await visible("trending-row"), false);
    assert.equal(await visible("home-row"), false);
    assert.equal(await visible("search"), true);
    await config({});
    assert.equal(await visible("guide"), true);
    assert.equal(await visible("mini-guide"), true);
    assert.equal(await visible("gaming-row"), true);
    assert.equal(await visible("trending-row"), true);
    await config({ hideComments: true });
    assert.equal(await visible("comments"), false);
    assert.equal(await visible("comments-button"), false);
    assert.equal(await visible("shorts-comments-panel"), false);
    assert.equal(await visible("mobile-comments"), false);
    await settings("mode", { profileId: "personal" });
    await delay(700);
    assert.equal(await visible("comments"), true);
    await settings("mode", { profileId: "focus" });
    await delay(700);
    assert.equal(await visible("comments"), false);
    await config({});
    assert.equal(await visible("comments"), true);
    assert.equal(await visible("comments-button"), true);
    assert.equal(await visible("shorts-comments-panel"), true);
    assert.equal(await visible("mobile-comments"), true);
    await evaluate(yt, "document.querySelector('#autoplay').addEventListener('click', function () { const state = this.querySelector('[aria-checked]'); const on = state.getAttribute('aria-checked') !== 'true'; state.setAttribute('aria-checked', String(on)); this.setAttribute('aria-label', on ? 'Autoplay is on' : 'Autoplay is off'); this.dataset.clicks = String(Number(this.dataset.clicks || 0) + 1); })");
    await config({ hideRelated: true });
    assert.equal(
      await evaluate(yt, "getComputedStyle(document.querySelector('#related')).display"),
      "none",
    );
    assert.equal(await evaluate(yt, "document.querySelector('#autoplay [aria-checked]').getAttribute('aria-checked')"), "false");
    assert.equal(await evaluate(yt, "document.querySelector('#autoplay').dataset.clicks"), "1");
    await config({});
    assert.equal(await evaluate(yt, "document.querySelector('#autoplay [aria-checked]').getAttribute('aria-checked')"), "true");
    assert.equal(await evaluate(yt, "document.querySelector('#autoplay').dataset.clicks"), "2");
    await config({ hideRelated: true });
    await settings("mode", { profileId: "personal" });
    await delay(700);
    assert.equal(await evaluate(yt, "document.querySelector('#autoplay [aria-checked]').getAttribute('aria-checked')"), "true");
    await settings("mode", { profileId: "focus" });
    await delay(700);
    assert.equal(await evaluate(yt, "document.querySelector('#autoplay [aria-checked]').getAttribute('aria-checked')"), "false");
    await config({});
    await config({ strictChannels: true, allowedChannels: ["@study"] });
    assert.equal(await reason(), "");
    await evaluate(yt, "document.querySelector('ytd-watch-flexy').removeAttribute('video-id'); document.querySelector('#owner a').href='/@study/videos'");
    await delay(700);
    assert.equal(await reason(), "", "missing optional video ID and channel tab URL do not reject an approved creator");
    await evaluate(yt, "document.querySelector('#owner a').href='https://www.youtube.com/channel/UC1ZBQ-F-yktYD4m5AzM6pww'");
    await config({ strictChannels: true, allowedChannels: ["@mustardchannel"] });
    assert.equal(await reason(), "", "approved handle resolves to its channel ID");
    await config({ strictChannels: true, allowedChannels: ["@mustardchannel"], blockedChannels: ["UC1ZBQ-F-yktYD4m5AzM6pww"] });
    assert.match(await reason(), /channel is blocked/, "blocked ID wins over approved handle");
    await evaluate(yt, "document.querySelector('#owner a').href='/@mustardchannel'");
    await config({ strictChannels: true, allowedChannels: ["UC1ZBQ-F-yktYD4m5AzM6pww"] });
    assert.equal(await reason(), "", "approved ID resolves to its handle");
    await evaluate(yt, "document.querySelector('#owner a').href='/channel/UCi4jNMmIABm_4Vm3Ip1zDJQ'");
    await delay(700);
    assert.match(await reason(), /allowed channels/, "recommended channel metadata is not treated as an alias");
    await evaluate(yt, "document.querySelector('#owner').innerHTML=''");
    await config({ strictChannels: true, allowedChannels: ["@study"] });
    assert.equal(await reason(), "", "no blocking countdown while the creator loads");
    assert.equal(await evaluate(yt, "document.documentElement.classList.contains('focusup-checking')"), true);
    await evaluate(yt, "document.querySelector('#owner').innerHTML='<ytd-channel-name><a href=\"/@study\">Study</a></ytd-channel-name>'");
    await delay(700);
    assert.equal(await reason(), "", "late approved creator clears the loading guard");
    assert.equal(await evaluate(yt, "document.documentElement.classList.contains('focusup-checking')"), false);
    await evaluate(yt, "document.querySelector('ytd-watch-flexy').setAttribute('video-id','stale')");
    await delay(700);
    assert.equal(await evaluate(yt, "document.documentElement.classList.contains('focusup-checking')"), true, "stale video owner does not authorize a new video");
    await delay(6500);
    assert.match(await reason(), /identified/, "unknown creators stay blocked after the loading window");
    await evaluate(yt, "document.querySelector('ytd-watch-flexy').setAttribute('video-id','one')");
    await delay(700);
    assert.equal(await reason(), "");
    await config({ strictChannels: true, allowedChannels: ["@other"] });
    assert.match(await reason(), /allowed channels/);
    await config({ blockedChannels: ["@study"] });
    assert.match(await reason(), /channel is blocked/);
    assert.equal(await visible("video-card"), false);
    await settings("mode", { profileId: "personal" });
    await delay(700);
    assert.equal(await reason(), "");
    await settings("mode", { profileId: "focus" });
    await config({ allowSearch: false });
    await evaluate(yt, "history.pushState({},'', '/results?search_query=test')");
    await delay(700);
    assert.equal(await reason(), "");
    await config({ allowSubscriptions: false });
    await evaluate(yt, "history.pushState({},'', '/feed/subscriptions')");
    await delay(700);
    assert.match(await reason(), /Subscriptions/);
    assert.equal(await visible("sub-row"), false);
    await config({ shorts: "first" });
    assert.equal(await visible("short-row"), false);
    assert.equal(await visible("mini-short-row"), false);
    await evaluate(yt, "history.pushState({},'', '/shorts/first')");
    await delay(700);
    assert.equal(await reason(), "");
    await evaluate(yt, "document.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', bubbles:true,cancelable:true}))");
    await delay(1000);
    assert.equal(await shortsCooldown(), true);
    const firstCount = await countdown("focusup-shorts-cooldown");
    assert.ok(firstCount.every(value => value === firstCount[0]), JSON.stringify(firstCount));
    if (process.argv.includes("--capture")) {
      await call("Emulation.setDeviceMetricsOverride", { width: 1812, height: 825, deviceScaleFactor: 1, mobile: false }, yt);
      const shot = await call("Page.captureScreenshot", { format: "png" }, yt);
      await writeFile(root + "/.test-captures/implemented-shorts-screen.png", Buffer.from(shot.data, "base64"));
    }
    await delay(1100);
    const nextCount = await countdown("focusup-shorts-cooldown");
    assert.ok(nextCount.every(value => value === nextCount[0]), JSON.stringify(nextCount));
    assert.ok(Number(nextCount[0]) < Number(firstCount[0]));
    await call("Page.reload", {}, yt);
    await delay(700);
    assert.equal(await shortsCooldown(), true);
    await delay(9000);
    assert.equal(await shortsCooldown(), false);
    assert.equal(await evaluate(yt, "location.pathname"), "/");
    assert.equal(await evaluate(yt, "document.dispatchEvent(new WheelEvent('wheel', {deltaY:20, cancelable:true}))"), true);
    await config({ shorts: "allow" });
    assert.equal(await visible("short-row"), true);
    assert.equal(await visible("sub-row"), true);
    await config({ shorts: "first" });
    await evaluate(yt, "history.pushState({},'', '/shorts/first')");
    await delay(700);
    await evaluate(yt, "history.pushState({},'', '/shorts/second')");
    await delay(1000);
    assert.equal(await shortsCooldown(), true);
    await config({ shorts: "block", hideSidebar: true, allowSubscriptions: false });
    assert.equal(await visible("short-card"), false);
    assert.equal(await visible("video-card"), true);
    assert.equal(await visible("home-row"), false);
    assert.equal(await visible("short-row"), false);
    assert.equal(await visible("sub-row"), false);
    await call("Page.navigate", { url: "https://www.youtube.com/shorts/first" }, yt);
    await delay(1000);
    assert.equal(await shortsCooldown(), true);
    await config({ allowVideos: false });
    await evaluate(yt, "history.pushState({},'', '/watch?v=one')");
    await delay(700);
    assert.match(await reason(), /Watching videos/);
    await config({ hideHome: true });
    await evaluate(yt, "history.pushState({},'', '/')");
    await delay(700);
    assert.equal(await visible("page-manager"), false);
    assert.equal(await visible("home-grid"), false);
    assert.equal(await visible("topics"), false);
    assert.equal(await visible("home-row"), true);
    assert.equal(await visible("search"), true);
    assert.equal(await reason(), "");
    await config({ hideHome: true, hideSidebar: true });
    assert.equal(await visible("page-manager"), false);
    assert.equal(await visible("guide"), false);
    assert.equal(await visible("search"), true);
    await evaluate(yt, "history.pushState({},'', '/results?search_query=study')");
    await delay(700);
    assert.equal(await visible("page-manager"), true);
    assert.equal(await visible("guide"), false);
    assert.equal(await reason(), "");
    await evaluate(yt, "history.pushState({},'', '/')");
    await delay(700);
    await config({ hideSidebar: true });
    assert.equal(await visible("page-manager"), true);
    assert.equal(await visible("guide"), false);
    await config({});
    assert.equal(await visible("page-manager"), true);
    assert.equal(await visible("home-grid"), true);
    assert.equal(await visible("topics"), true);
    assert.equal(await reason(), "");
    // Settings form saves to only the selected profile.
    const { targetId: settingsId } = await call("Target.createTarget", {
      url: extension + "/settings/youtube.html",
    });
    const { sessionId: settingsPage } = await call("Target.attachToTarget", {
      targetId: settingsId,
      flatten: true,
    });
    await delay(700);
    assert.equal(
      await evaluate(settingsPage, "document.querySelector('#status').textContent"),
      "Focus Mode settings loaded.",
    );
    await evaluate(
      settingsPage,
      "document.querySelector('[name=hideRelated]').checked=true;document.querySelector('#config').requestSubmit()",
    );
    await delay(700);
    assert.match(
      await evaluate(settingsPage, "document.querySelector('#status').textContent"),
      /have been saved/,
    );
    assert.equal((await settings("get")).youtube.focus.hideRelated, true);
    assert.equal((await settings("get")).youtube.personal.hideRelated, false);
    await evaluate(settingsPage, "document.querySelector('[name=hideComments]').click();document.querySelector('#config').requestSubmit()");
    await delay(700);
    assert.equal((await settings("get")).youtube.focus.hideComments, true);
    assert.equal((await settings("get")).youtube.personal.hideComments, false);
    console.log(
      "PASS: browser adapter fixtures: recommendation CSS, channels, unknown-channel policy, SPA routes, live mode changes, Shorts first/all/off, search always available, subscriptions, video pages, blank Home, full sidebar removal, autoplay control, comments hiding and settings persistence.",
    );

    console.log(
      "PASS: browser loaded extension; popup initialized; real DNR redirects root/subdomain; explanation rendered; mode isolation and removal verified.",
    );

    if (process.argv.includes("--channels-live")) {
      const { targetId } = await call("Target.createTarget", { url: "about:blank" });
      const { sessionId: liveChannels } = await call("Target.attachToTarget", { targetId, flatten: true });
      await config({ strictChannels: true, allowedChannels: ["@mustardchannel", "@mustardlonghaul"] });
      for (const handle of ["MustardChannel", "MustardLongHaul"]) {
        await call("Page.navigate", { url: "https://www.youtube.com/@" + handle + "/videos" }, liveChannels);
        await delay(6000);
        const page = await evaluate(liveChannels, `({
          url: location.href,
          reason: document.querySelector('#focusup-reason')?.textContent || '',
          video: [...document.querySelectorAll('a[href*="/watch?"]')].map(a => a.href)[0],
          title: document.title
        })`);
        assert.equal(page.reason, "", JSON.stringify(page));
        assert.ok(page.video, "Live channel video available: " + JSON.stringify(page));
        await call("Page.navigate", { url: page.video }, liveChannels);
        await delay(6000);
        const watch = await evaluate(liveChannels, `({
          url: location.href,
          reason: document.querySelector('#focusup-reason')?.textContent || '',
          checking: document.documentElement.classList.contains('focusup-checking'),
          owner: document.querySelector('ytd-watch-metadata #owner a, ytd-watch-flexy #owner a')?.href,
          title: document.title
        })`);
        assert.equal(watch.reason, "", JSON.stringify(watch));
        assert.equal(watch.checking, false, JSON.stringify(watch));
        assert.ok(watch.owner, "Live video creator identified: " + JSON.stringify(watch));
        await config({ strictChannels: true, allowedChannels: ["@mustardchannel", "@mustardlonghaul"], blockedChannels: ["@" + handle.toLowerCase()] });
        assert.match(await evaluate(liveChannels, "document.querySelector('#focusup-reason')?.textContent || ''"), /channel is blocked/);
        await settings("mode", { profileId: "personal" });
        await delay(700);
        assert.equal(await evaluate(liveChannels, "document.querySelector('#focusup-reason')?.textContent || ''"), "");
        await settings("mode", { profileId: "focus" });
        await config({ strictChannels: true, allowedChannels: ["@mustardchannel", "@mustardlonghaul"] });
        console.log("PASS: live " + handle + " channel and video access, blocked-channel precedence and mode switching.");
      }
    }

    if (process.argv.includes("--live")) {
      const { targetId: homeId } = await call("Target.createTarget", { url: "https://www.youtube.com/" });
      const { sessionId: home } = await call("Target.attachToTarget", { targetId: homeId, flatten: true });
      await call("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false }, home);
      const inspectHome = () => evaluate(home, String.raw`[...document.querySelectorAll("ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer")]
        .filter(row => [...row.querySelectorAll("a[href]")].some(a => /^\/shorts(?:\/|$)/.test(new URL(a.href).pathname)) ||
          row.querySelector(".title")?.textContent.trim() === "Shorts")
        .map(row => getComputedStyle(row).display)`);
      let before = [];
      for (let attempt = 0; attempt < 15; attempt++) {
        before = await inspectHome();
        if (before.some(display => display !== "none")) break;
        await delay(500);
      }
      if (before.some(display => display !== "none")) {
        await config({ shorts: "block", hideSidebar: true, allowSubscriptions: false });
        const blocked = await inspectHome();
        assert.ok(blocked.length > 0 && blocked.every(display => display === "none"), JSON.stringify(blocked));
        await config({});
        assert.ok((await inspectHome()).some(display => display !== "none"));
        console.log("PASS: live YouTube Home hides and restores the actual Shorts sidebar entry.");
      } else {
        console.log("SKIP: live YouTube did not render a visible Shorts sidebar entry.");
      }

      const homeState = () => evaluate(home, `(() => {
        const manager = document.querySelector('ytd-page-manager');
        const guide = document.querySelector('#guide, ytd-guide-renderer');
        const search = [...document.querySelectorAll('ytd-masthead input, ytd-masthead ytd-searchbox, ytd-masthead yt-searchbox, ytd-masthead [role=search]')].find(el => el.getClientRects().length > 0);
        return {
          app: !!document.querySelector('ytd-app'),
          manager: manager ? getComputedStyle(manager).display : null,
          guide: guide ? getComputedStyle(guide).display : null,
          search: !!search,
        };
      })()`);
      const liveHome = await homeState();
      if (liveHome.app && liveHome.manager && liveHome.search) {
        await config({ hideHome: true, hideSidebar: true });
        const hidden = await homeState();
        assert.equal(hidden.manager, "none");
        assert.equal(hidden.search, true);
        if (hidden.guide) assert.equal(hidden.guide, "none");
        await config({ hideHome: false, hideSidebar: true });
        const sidebarOnly = await homeState();
        assert.notEqual(sidebarOnly.manager, "none");
        if (sidebarOnly.guide) assert.equal(sidebarOnly.guide, "none");
        await config({ hideHome: true });
        const homeOnly = await homeState();
        assert.equal(homeOnly.manager, "none");
        if (homeOnly.guide) assert.notEqual(homeOnly.guide, "none");
        await config({});
        console.log("PASS: live YouTube Home, full sidebar and search visibility.");
      } else {
        console.log("SKIP: live YouTube Home did not expose the standard feed and search layout.", JSON.stringify(liveHome));
      }

      const { targetId: liveId } = await call("Target.createTarget", {
        url: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
      });
      const { sessionId: live } = await call("Target.attachToTarget", {
        targetId: liveId,
        flatten: true,
      });
      await delay(12000);
      const report = await evaluate(
        live,
        "({title:document.title,ownerLinks:document.querySelectorAll('#owner ytd-channel-name a').length,app:!!document.querySelector('ytd-app'),text:document.body.innerText.slice(0,300)})",
      );
      console.log("LIVE YouTube:", JSON.stringify(report));
      if (report.app) {
        const autoplayStatus = () => evaluate(live, "document.querySelector('.ytp-autonav-toggle-button')?.getAttribute('aria-checked') ?? null");
        const originalAutoplay = await autoplayStatus();
        if (originalAutoplay === "true" || originalAutoplay === "false") {
          await config({ hideRelated: true });
          assert.equal(await autoplayStatus(), "false");
          await call("Page.reload", {}, live);
          await delay(4000);
          assert.equal(await autoplayStatus(), "false");
          await config({});
          assert.equal(await autoplayStatus(), originalAutoplay);
          console.log("PASS: live YouTube autoplay turns off, stays off after reload and restores its prior state.");
        } else {
          console.log("SKIP: live YouTube did not render an autoplay switch.");
        }
        await evaluate(live, "window.scrollTo(0, document.body.scrollHeight)");
        await delay(1200);
        const commentsDisplay = () => evaluate(live, "(() => { const comments = document.querySelector('ytd-comments'); return comments ? getComputedStyle(comments).display : null; })()");
        const beforeComments = await commentsDisplay();
        if (beforeComments && beforeComments !== "none") {
          await config({ hideComments: true });
          assert.equal(await commentsDisplay(), "none");
          await config({});
          assert.notEqual(await commentsDisplay(), "none");
          console.log("PASS: live YouTube comments hide and restore.");
        } else {
          console.log("SKIP: live YouTube did not render a visible comments section.");
        }
        await config({ allowVideos: false });
        await delay(700);
        assert.match(
          await evaluate(live, "document.querySelector('#focusup-reason')?.textContent || ''"),
          /Watching videos/,
        );

        await call("Page.reload", {}, live);
        await delay(4000);
        assert.match(
          await evaluate(live, "document.querySelector('#focusup-reason')?.textContent || ''"),
          /Watching videos/,
        );
        const owner = await evaluate(
          live,
          "document.querySelector('#owner ytd-channel-name a')?.href",
        );
        assert.ok(owner, "Live creator link available");
        await config({ strictChannels: true, allowedChannels: [owner] });
        await delay(700);
        assert.equal(
          await evaluate(live, "document.querySelector('#focusup-reason')?.textContent || ''"),
          "",
        );
        await config({ blockedChannels: [owner] });
        await delay(700);
        assert.match(
          await evaluate(live, "document.querySelector('#focusup-reason')?.textContent || ''"),
          /channel is blocked/,
        );
        console.log(
          "PASS: live YouTube page gate, reload persistence, creator allowlist and blocklist.",
        );
      }
    }

    if (!process.argv.includes("--youtube-only")) {
      await testInstagram({
        call,
        evaluate,
        settings,
        delay,
        extension,
        live: process.argv.includes("--live"),
        setEventHandler: (handler) => {
          eventHandler = handler;
        },
      });
    }
  }
  if (!studyOnly && !websiteOnly && !process.argv.includes("--youtube-only") && !process.argv.includes("--reload-only") && !process.argv.includes("--home-only")) {
    await testSettings({
      call,
      evaluate,
      settings,
      delay,
      extension,
      setEventHandler: (handler) => {
        eventHandler = handler;
      },
    });
  }
  assert.deepEqual(runtimeErrors, [], "Unhandled browser runtime errors: " + JSON.stringify(runtimeErrors));
  console.log("PASS: no unhandled JavaScript exceptions in instrumented browser targets.");
  await call("Browser.close");
} finally {
  if (ws) {
    ws.close();
  }
  browser.kill();
}
