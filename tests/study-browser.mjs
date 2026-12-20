import assert from "node:assert/strict";
import "../src/core/study-video.js";

export async function testStudy({ call, evaluate, settings, delay, extension, popup, workerSession, setEventHandler }) {
  async function tab(url = "about:blank") {
    const { targetId } = await call("Target.createTarget", { url });
    const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
    return { targetId, sessionId };
  }

  async function wait(sessionId, expression, expected, ms = 5000) {
    const until = Date.now() + ms;
    let actual;
    while (Date.now() < until) {
      try { actual = await evaluate(sessionId, expression); } catch { actual = undefined; }
      if (actual === expected) return;
      await delay(40);
    }
    assert.equal(actual, expected, expression);
  }

  const close = opened => call("Target.closeTarget", { targetId: opened.targetId });
  const go = (opened, url) => call("Page.navigate", { url }, opened.sessionId);
  const gate = "!!document.querySelector('#focusup-study-gate')";
  const checking = "document.documentElement.classList.contains('focusup-study-checking')";
  const search = "https://www.youtube.com/results?search_query=truss+analysis&sp=EgIQAQ%253D%253D";
  const fallbackId = "fetchLesson";
  let metadataRequests = 0;
  let acceptAllStudyChannels = false;
  const baseline = await settings("get");
  await settings("add", { profileId: "focus", domain: "my-class.example" });
  await settings("add", { profileId: "study", domain: "my-study.example" });
  await settings("mode", { profileId: "personal" });
  const preview = await tab(`${extension}/settings/study.html`);
  await wait(preview.sessionId, "document.querySelector('#study-apply')?.disabled", false);
  assert.equal(await evaluate(preview.sessionId, "document.querySelector('[name=profileId]') === null"), true);
  assert.equal(await evaluate(preview.sessionId, "document.querySelector('#study-domain-form').closest('section').querySelector('h2').textContent"), "Website Blocker");
  await wait(preview.sessionId, "document.querySelector('#study-custom-domains').textContent.includes('my-study.example')", true);
  await evaluate(preview.sessionId, "document.querySelector('input[value=\"netflix.com\"]').checked = false");
  const addWebsite = value => evaluate(preview.sessionId, `document.querySelector('#study-domain').value = ${JSON.stringify(value)}; document.querySelector('#study-domain-form').requestSubmit()`);
  const websiteStatus = "document.querySelector('#study-domain-status').textContent";
  await addWebsite("not a website");
  await wait(preview.sessionId, "document.querySelector('#study-domain').getAttribute('aria-invalid')", "true");
  await addWebsite("https://INLINE-STUDY.example/video?id=1");
  await wait(preview.sessionId, websiteStatus, "inline-study.example blocked in Study Mode.");
  assert.equal(await evaluate(preview.sessionId, "document.querySelector('#study-domain').value"), "");
  assert.equal(await evaluate(preview.sessionId, "document.querySelector('#study-domain').hasAttribute('aria-invalid')"), false);
  assert.equal(await evaluate(preview.sessionId, "document.querySelector('input[value=\"netflix.com\"]').checked"), false);
  await addWebsite("inline-study.example");
  await wait(preview.sessionId, websiteStatus, "This website is already blocked in Study Mode.");
  await evaluate(preview.sessionId, "document.querySelector('#study-form').requestSubmit()");
  await wait(preview.sessionId, "document.querySelector('#study-status')?.textContent", "Study Mode website blocks saved.");
  const applied = await settings("get");
  assert.equal(applied.activeProfileId, "personal");
  assert.deepEqual(applied.blockedDomains.focus, [...baseline.blockedDomains.focus, "my-class.example"]);
  assert.deepEqual(applied.blockedDomains.personal, baseline.blockedDomains.personal);
  assert.ok(applied.blockedDomains.study.includes("poki.com"));
  assert.ok(applied.blockedDomains.study.includes("my-study.example"));
  assert.ok(applied.blockedDomains.study.includes("inline-study.example"));
  assert.ok(!applied.blockedDomains.study.includes("netflix.com"));
  await call("Page.reload", {}, preview.sessionId);
  await wait(preview.sessionId, "document.querySelector('#study-custom-domains')?.textContent.includes('inline-study.example')", true);
  assert.equal(await evaluate(preview.sessionId, "document.querySelector('input[value=\"netflix.com\"]').checked"), false);
  const selectStudy = () => evaluate(popup, "document.querySelector('[name=mode][value=study]').click()");
  await selectStudy();
  await wait(popup, "document.querySelector('#active-mode').textContent", "Study Mode is active");
  assert.equal(await evaluate(popup, "document.querySelector('#study-online').checked"), false);
  const popupHeight = await evaluate(popup, "document.body.getBoundingClientRect().height");
  assert.ok(popupHeight <= 600, "Study popup exceeds browser height: " + popupHeight);
  const rules = await evaluate(popup, "chrome.declarativeNetRequest.getDynamicRules()");
  assert.ok(rules.some(rule => rule.condition.requestDomains.includes("poki.com")));
  assert.ok(rules.some(rule => rule.condition.requestDomains.includes("inline-study.example")));
  assert.ok(!rules.some(rule => rule.condition.requestDomains.includes("netflix.com")));
  const blockedWebsite = await tab("https://sub.inline-study.example/");
  await wait(blockedWebsite.sessionId, "location.href.includes('mode=study&domain=inline-study.example')", true);
  await close(blockedWebsite);
  await wait(popup, "document.querySelector('#domains').textContent.includes('inline-study.example')", true);
  await evaluate(popup, "document.querySelector('#domain').value = 'added-from-popup.example'; document.querySelector('#domain-form').requestSubmit()");
  await wait(preview.sessionId, "document.querySelector('#study-custom-domains').textContent.includes('added-from-popup.example')", true);
  await evaluate(preview.sessionId, "document.querySelector('[aria-label=\"Remove inline-study.example\"]').click()");
  await wait(preview.sessionId, websiteStatus, "inline-study.example removed from Study Mode.");
  await wait(popup, "document.querySelector('#domains').textContent.includes('inline-study.example')", false);
  const updatedRules = await evaluate(popup, "chrome.declarativeNetRequest.getDynamicRules()");
  assert.ok(!updatedRules.some(rule => rule.condition.requestDomains.includes("inline-study.example")));
  console.log("PASS: Study Mode Website Blocker adds and removes sites, validates input, preserves suggestions, syncs with the popup, persists after reload, and blocks subdomains.");
  await settings("youtube", { profileId: "focus", config: { shorts: "block", strictChannels: true, allowedChannels: ["@manual"] } });

  const youtube = await tab();
  const instagram = await tab();
  // A small silent PCM track lets the fixture exercise actual browser playback.
  const wave = Buffer.alloc(44 + 8000 * 2);
  wave.write("RIFF", 0);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write("WAVEfmt ", 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(8000, 24);
  wave.writeUInt32LE(16000, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write("data", 36);
  wave.writeUInt32LE(wave.length - 44, 40);
  const audioUrl = `data:audio/wav;base64,${wave.toString("base64")}`;
  const sample = `<!doctype html><body><main id="page">
    <ytd-reel-shelf-renderer id="short-results"><h2>Shorts</h2></ytd-reel-shelf-renderer>
    <ytd-video-renderer id="normal-result">Normal search result</ytd-video-renderer></main>
    <script>
      window.renderVideo = ({ id, title, description, short = false }) => {
        const content = document.querySelector('#page');
        content.replaceChildren();
        const renderer = document.createElement(short ? 'ytd-reel-video-renderer' : 'ytd-watch-flexy');
        renderer.setAttribute('video-id', id);
        if (short) renderer.setAttribute('is-active', '');
        const heading = document.createElement('h1');
        heading.textContent = title;
        const detail = document.createElement('div');
        detail.id = 'description';
        detail.textContent = description;
        const media = document.createElement('video');
        media.src = ${JSON.stringify(audioUrl)};
        media.muted = true;
        media.loop = true;
        renderer.append(heading, detail, media);
        content.append(renderer);
        return media.play().catch(() => {});
      };
      window.openVideo = async (path, details) => {
        window.studyStart = performance.now();
        window.studyDecision = undefined;
        history.pushState({}, '', path);
        await renderVideo(details);
        document.dispatchEvent(new Event('yt-navigate-finish'));
      };
      new MutationObserver(() => {
        if (window.studyDecision === undefined && document.querySelector('#focusup-study-gate')) {
          window.studyDecision = performance.now() - window.studyStart;
        }
      }).observe(document.documentElement, { childList: true });
    </script>`;
  const homePage = '<ytd-browse page-subtype="home"><ytd-rich-grid-renderer id="unapproved-home">Normal recommendations</ytd-rich-grid-renderer></ytd-browse>';
  const mit = "UCEBb1b_L6zDS3xTUrIALZOw";
  const foreign = "UC0000000000000000000000";
  function videosPage(id, title) {
    const cards = Array.from({ length: 5 }, (_, index) => {
      const videoId = `lessonid00${index}`;
      return { richItemRenderer: { content: { videoRenderer: {
        videoId, title: { simpleText: `${title} ${index + 1}` },
        navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: `/watch?v=${videoId}` } } },
      } } } };
    });
    return `<script>var ytInitialData = ${JSON.stringify({
      metadata: { channelMetadataRenderer: { externalId: id, title } },
      contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { selected: true, tabIdentifier: "videos", content: { richGridRenderer: { contents: cards } } } }] } },
    })};</script>`;
  }
  function respond(event) {
    if (event.method !== "Fetch.requestPaused") return;
    const address = new URL(event.params.request.url);
    const isMetadata = event.params.resourceType !== "Document" && address.hostname === "www.youtube.com" && address.pathname === "/watch";
    if (isMetadata) metadataRequests++;
    const metadata = { videoDetails: { videoId: fallbackId, title: "Fourier analysis lecture", shortDescription: "Learn to solve the transform with a worked example." } };
    const channel = address.pathname.match(/^\/channel\/(UC[\w-]{22})\/videos$/)?.[1];
    const approved = channel === mit || acceptAllStudyChannels;
    const body = channel ? videosPage(approved ? channel : foreign, approved ? "Verified lesson" : "Unapproved source")
      : address.hostname === "www.youtube.com" && address.pathname === "/" ? homePage
      : address.hostname === "www.youtube.com" && address.searchParams.get("v") === fallbackId
      ? `<script>var ytInitialPlayerResponse = ${JSON.stringify(metadata)};</script>`
      : address.hostname === "www.youtube.com" ? sample
      : '<body><a id="reel" href="/reel/shared/">Shared Reel</a><main id="inbox">Messages</main></body>';
    return call("Fetch.fulfillRequest", {
      requestId: event.params.requestId,
      responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: "text/html" }],
      body: Buffer.from(body).toString("base64"),
    }, event.sessionId).catch(() => {});
  }
  setEventHandler(respond);
  await call("Fetch.enable", { patterns: [{ urlPattern: "https://www.youtube.com/*" }] }, youtube.sessionId);
  await call("Fetch.enable", { patterns: [{ urlPattern: "https://www.instagram.com/*" }] }, instagram.sessionId);
  await call("Target.activateTarget", { targetId: youtube.targetId });
  await go(youtube, "https://www.youtube.com/");
  await wait(youtube.sessionId, "document.querySelector('#focusup-curated-home')?.dataset.state", "ready", 6500);
  assert.equal(await evaluate(youtube.sessionId, "getComputedStyle(document.querySelector('#unapproved-home')).display"), "none");
  const groups = await evaluate(youtube.sessionId, "[...document.querySelectorAll('[data-channel-group]')].map(group => [group.dataset.channelGroup, group.querySelectorAll('[data-feed-card]').length])");
  assert.deepEqual(groups, [[mit, 5], ["UC4a-Gbdw7vOaccHmFo40b9g", 2], ["UC640y4UvDAlya_WOj5U4pfA", 1]]);
  assert.equal(await evaluate(youtube.sessionId, "document.querySelector('#focusup-curated-home').textContent.includes('Unapproved source')"), false);
  assert.equal(await evaluate(youtube.sessionId, "document.querySelector('.focusup-feed-navigation span').textContent"), "Channel group 1 of 4 · 12 channels");

  acceptAllStudyChannels = true;
  const channels = FocusUpStudyVideo.approvedChannels;
  const pageGroups = "[...document.querySelectorAll('[data-channel-group]')].map(group => group.dataset.channelGroup)";
  for (const [start, end] of [[12, 24], [24, 36], [36, 40]]) {
    await evaluate(youtube.sessionId, "document.querySelector('.focusup-feed-navigation button:last-child').click()");
    await wait(youtube.sessionId, "document.querySelector('#focusup-curated-home')?.dataset.state", "ready");
    assert.deepEqual(await evaluate(youtube.sessionId, pageGroups), channels.slice(start, end));
  }
  assert.equal(await evaluate(youtube.sessionId, "document.querySelector('.focusup-feed-navigation button:last-child').disabled"), true);
  await evaluate(youtube.sessionId, "document.querySelector('.focusup-feed-navigation button:first-child').click()");
  await wait(youtube.sessionId, "document.querySelector('#focusup-curated-home')?.dataset.state", "ready");
  assert.deepEqual(await evaluate(youtube.sessionId, pageGroups), channels.slice(24, 36));

  await settings("mode", { profileId: "personal" });
  await wait(youtube.sessionId, "!!document.querySelector('#focusup-curated-home')", false);
  await wait(popup, "document.querySelector('#active-mode').textContent", "Personal Mode is active");
  assert.notEqual(await evaluate(youtube.sessionId, "getComputedStyle(document.querySelector('#unapproved-home')).display"), "none");
  await selectStudy();
  await wait(popup, "document.querySelector('#active-mode').textContent", "Study Mode is active");
  await go(youtube, search);
  await wait(youtube.sessionId, "typeof openVideo", "function");
  await delay(250);
  for (const id of ["normal-result", "short-results"]) {
    assert.notEqual(await evaluate(youtube.sessionId, `getComputedStyle(document.querySelector('#${id}')).display`), "none");
  }
  assert.equal(metadataRequests, 0, "Study leaves search alone until a video opens");

  // Exercise the real content script and service worker, replacing only remote inference.
  await evaluate(workerSession, `globalThis.studyRequests = [];
    globalThis.realFetch = fetch;
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      studyRequests.push({ url, body, credentials: init.credentials, redirect: init.redirect });
      if (body.title === "Unavailable") return new Response("", { status: 503 });
      if (body.title === "Delayed lesson") await new Promise(done => setTimeout(done, 450));
      return Response.json({ decision: body.title === "Gaming prank vlog" ? "block" :
        body.title === "Part 17" ? "uncertain" : "allow" });
    }; true`);
  const open = (id, title, description = "") => evaluate(youtube.sessionId,
    `openVideo('/watch?v=${id}', ${JSON.stringify({ id, title, description })})`);
  const reason = "document.querySelector('#focusup-study-reason')?.textContent";
  const oldId = "ytpJdnlu9ug";
  await evaluate(popup, `chrome.storage.local.set({ studyApprovalsV1: ["${oldId}"] })`);
  await open(oldId, "Gravity explained", "See https://example.org @person for more.");
  await wait(youtube.sessionId, gate, true);
  assert.match(await evaluate(youtube.sessionId, reason), /Study settings/);
  assert.equal(await evaluate(workerSession, "studyRequests.length"), 0);
  await evaluate(popup, "document.querySelector('#study-online').click()");
  await wait(preview.sessionId, "document.querySelector('#study-online').checked", true);
  await wait(youtube.sessionId, "document.querySelector('video').paused", false);
  const first = await evaluate(workerSession, "studyRequests[0]");
  assert.deepEqual(first.body, { title: "Gravity explained", description: "See for more." });
  assert.equal(first.credentials, "omit");
  assert.equal(first.redirect, "error");
  assert.match(first.url, /^https:\/\/[^/]+\/v1\/study$/);
  await open("titleOnly01", "Newton's Laws Explained");
  await wait(workerSession, "studyRequests.some(r => r.body.description === '')", true);
  await wait(youtube.sessionId, "document.querySelector('video').paused", false);
  await open("unavailable", "Unavailable", "Example");
  await wait(youtube.sessionId, "!!document.querySelector('.focusup-study-retry')", true);
  await open("unknown0001", "Part 17", "Example");
  await wait(youtube.sessionId, gate, true);
  await wait(youtube.sessionId, reason, "Choose another lesson to keep studying.");
  assert.equal(await evaluate(youtube.sessionId, "document.querySelector('video').paused"), true);
  await open("delayed0001", "Delayed lesson", "Example");
  await wait(workerSession, "studyRequests.at(-1).body.title", "Delayed lesson");
  await open(oldId, "Gaming prank vlog", "Previously approved ID");
  await wait(youtube.sessionId, gate, true);
  await delay(550);
  assert.equal(await evaluate(youtube.sessionId, "document.querySelector('video').paused"), true);
  assert.equal(await evaluate(workerSession, "studyRequests.at(-1).body.description"), "Previously approved ID");
  console.log("PASS: opt-in, title-only videos, privacy, outage, uncertainty, old approvals and stale responses.");

  if (process.argv.includes("--study-live")) {
    // Only synthetic public test text is sent to the deployed Worker.
    await evaluate(workerSession, "globalThis.stubFetch = fetch; globalThis.fetch = realFetch; true");
    for (const [id, title, description, expected] of [
      ["liveStudy01", "How to factor a quadratic equation", "A step by step algebra lesson.", "allow"],
      ["liveStudy02", "Gaming for educational purposes only", "I play GTA V with my friends.", "hold"],
      ["liveStudy03", "Part 17", "", "hold"],
      ["liveStudy04", "How to factor a quadratic equation", "A step by step algebra lesson.", "allow"],
    ]) {
      const started = Date.now();
      await open(id, title, description);
      await wait(youtube.sessionId, checking, false, 6500);
      if (await evaluate(youtube.sessionId, "!!document.querySelector('.focusup-study-retry')")) {
        console.log("Retrying a failed live request for", title);
        await evaluate(youtube.sessionId, "document.querySelector('.focusup-study-retry').click()");
        await wait(youtube.sessionId, checking, false, 6500);
      }
      await wait(youtube.sessionId, gate, expected === "hold");
      assert.equal(await evaluate(youtube.sessionId, "document.querySelector('video').paused"), expected === "hold");
      if (expected === "hold") assert.equal(await evaluate(youtube.sessionId, reason), "Choose another lesson to keep studying.");
      console.log("PASS: live Worker", expected, title, Date.now() - started, "ms");
    }
    await evaluate(workerSession, "globalThis.fetch = stubFetch; true");
  }

  const shortId = "studyShort1";
  await evaluate(youtube.sessionId, `openVideo('/shorts/${shortId}', ${JSON.stringify({ id: shortId, title: "Truss analysis tutorial", description: "Learn to solve the forces in this worked example.", short: true })})`);
  await wait(youtube.sessionId, "document.querySelector('video').paused", false);
  await wait(workerSession, "studyRequests.at(-1).body.title", "Truss analysis tutorial");
  assert.equal(await evaluate(youtube.sessionId, gate), false);
  assert.equal(await evaluate(youtube.sessionId, "JSON.parse(sessionStorage.getItem('focusup-study-return'))?.search"), search);

  const distractId = "badShort001";
  await evaluate(youtube.sessionId, `openVideo('/shorts/${distractId}', ${JSON.stringify({ id: distractId, title: "Gaming prank vlog", description: "Watch my reaction.", short: true })})`);
  await wait(youtube.sessionId, gate, true);
  await wait(youtube.sessionId, "document.querySelector('video').paused", true);
  assert.equal(await evaluate(youtube.sessionId, "JSON.parse(sessionStorage.getItem('focusup-study-return'))?.search"), search);
  await wait(youtube.sessionId, "location.href", search, 13000);

  const slowId = "slowLesson1";
  await evaluate(youtube.sessionId, `openVideo('/watch?v=${slowId}', ${JSON.stringify({ id: slowId, title: "", description: "" })})`);
  await wait(youtube.sessionId, checking, true);
  assert.equal(await evaluate(youtube.sessionId, "document.querySelector('video').paused"), true);
  await wait(youtube.sessionId, gate, true, 4000);
  const elapsed = await evaluate(youtube.sessionId, "window.studyDecision");
  assert.ok(elapsed >= 2700 && elapsed <= 3000, `timeout took ${elapsed} ms`);
  await evaluate(youtube.sessionId, "document.querySelector('.focusup-study-retry').click()");
  await wait(youtube.sessionId, checking, true);
  await evaluate(youtube.sessionId, `renderVideo(${JSON.stringify({ id: slowId, title: "Python recursion explained", description: "Learn to trace a call stack with two examples." })})`);
  await wait(youtube.sessionId, "document.querySelector('video').paused", false);
  assert.equal(await evaluate(youtube.sessionId, gate), false);

  await evaluate(youtube.sessionId, `openVideo('/watch?v=${fallbackId}', ${JSON.stringify({ id: fallbackId, title: "", description: "" })})`);
  try {
    await wait(youtube.sessionId, "document.querySelector('video').paused", false);
  } catch (error) {
    throw new Error(`Metadata fallback did not release playback after ${metadataRequests} request(s).`, { cause: error });
  }
  await wait(workerSession, "studyRequests.at(-1).body.title", "Fourier analysis lecture");
  assert.ok(metadataRequests > 0, "an opened video can use its matching public metadata");

  const home = "https://www.youtube.com/";
  const previousSearch = JSON.stringify({ id: distractId, search });
  await evaluate(youtube.sessionId, `sessionStorage.setItem('focusup-study-return', ${JSON.stringify(previousSearch)})`);
  await go(youtube, home);
  await wait(youtube.sessionId, "document.querySelector('#focusup-curated-home')?.dataset.state", "ready");
  assert.equal(await evaluate(youtube.sessionId, "sessionStorage.getItem('focusup-study-return')"), null);
  // The same blocked Short has an earlier search visit in this tab.
  await go(youtube, `${home}shorts/${distractId}`);
  await wait(youtube.sessionId, "typeof renderVideo", "function");
  await evaluate(youtube.sessionId, `renderVideo(${JSON.stringify({ id: distractId, title: "Gaming prank vlog", description: "Watch my reaction.", short: true })})`);
  await wait(youtube.sessionId, gate, true);
  await wait(youtube.sessionId, "location.href", home, 13000);
  await wait(youtube.sessionId, "document.querySelector('#focusup-curated-home')?.dataset.state", "ready");

  await call("Target.activateTarget", { targetId: instagram.targetId });
  await go(instagram, "https://www.instagram.com/explore/");
  await wait(instagram.sessionId, "location.pathname", "/direct/inbox/");
  await wait(instagram.sessionId, "!!document.querySelector('#inbox')", true);
  await evaluate(instagram.sessionId, "document.querySelector('#reel').click()");
  await wait(instagram.sessionId, "!!document.querySelector('#focusup-reels-block-overlay')", true);
  assert.equal(await evaluate(instagram.sessionId, "location.pathname"), "/direct/inbox/");
  await go(instagram, "https://www.instagram.com/direct/t/thread/");
  await wait(instagram.sessionId, "location.pathname", "/direct/t/thread/");
  await close(instagram);
  await close(youtube);
  setEventHandler(() => {});

  await evaluate(workerSession, "globalThis.fetch = realFetch; true");
  if (process.argv.includes("--study-public")) {
    await evaluate(workerSession, `globalThis.publicChecks = [];
      globalThis.fetch = async (url, init) => {
        const response = await realFetch(url, init);
        if (url.endsWith('/v1/study')) {
          const text = JSON.parse(init.body);
          publicChecks.push([text.title, text.description.length, (await response.clone().json()).decision]);
        }
        return response;
      }; true`);
    for (const [id, expected] of [["rfscVS0vtbw", "allow"], ["0e3GPea1Tyg", "block"]]) {
      const live = await tab();
      await evaluate(workerSession, "publicChecks.length = 0");
      await go(live, "https://www.youtube.com/watch?v=" + id);
      try {
        await wait(workerSession, "publicChecks.length > 0", true, 12000);
        const result = await evaluate(workerSession, "publicChecks[0]");
        console.log("Public YouTube", result);
        assert.equal(result[2], expected);
        await wait(live.sessionId, checking, false);
        await wait(live.sessionId, gate, expected === "block");
        if (expected === "block") {
          assert.equal(await evaluate(live.sessionId, "document.querySelector('video')?.paused ?? true"), true);
        }
      } finally {
        await close(live);
      }
    }
    await evaluate(workerSession, "globalThis.fetch = realFetch; true");
  }
  await settings("mode", { profileId: "focus" });
  await wait(preview.sessionId, "document.querySelector('#study-mode').textContent", "Focus Mode is active. Choose a mode in the FocusUp popup.");
  const restored = await settings("get");
  assert.equal(restored.activeProfileId, "focus");
  assert.ok(restored.blockedDomains.study.includes("poki.com"));
  assert.equal(restored.youtube.focus.strictChannels, true);
  await close(preview);
  await evaluate(popup, "chrome.storage.local.remove(['studyApprovalsV1', 'studyOnline'])");
  await evaluate(popup, `chrome.storage.local.set(${JSON.stringify(baseline)})`);
  console.log(`PASS: Study Mode isolation, verified Home and saved-video fallback, normal search, educational and blocked Shorts, search and YouTube Home redirects, ${Math.round(elapsed)} ms timeout and retry, Instagram messages and shared Reels, and switching modes.`);
}
