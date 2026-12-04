import assert from "node:assert/strict";

export async function testYouTubeHome({call, evaluate, delay, popup, settings, setEventHandler}) {
  const channels = new Map(["@teded", "@mustardchannel", "@other"].map((handle, index) => [handle, {
    handle,
    id: "UC" + String(index + 1).padStart(22, "0"),
    index: index + 1,
  }]));
  const fixture = '<!doctype html><html><body><ytd-app><ytd-masthead><input aria-label="Search"></ytd-masthead><ytd-browse page-subtype="home"><ytd-rich-grid-renderer>' +
    '<ytd-rich-item-renderer id="first"><yt-lockup-view-model id="nested"><a href="/watch?v=ted-one"><img></a><yt-content-metadata-view-model><a href="/@teded">TED-Ed</a></yt-content-metadata-view-model></yt-lockup-view-model></ytd-rich-item-renderer>' +
    '<ytd-rich-item-renderer id="duplicate"><a href="/watch?v=ted-one&amp;list=ignored"><img></a><ytd-channel-name><a href="/@teded">TED-Ed</a></ytd-channel-name></ytd-rich-item-renderer>' +
    '<ytd-rich-item-renderer id="second"><a href="/watch?v=ted-two"><img></a><ytd-channel-name><a href="/@teded">TED-Ed</a></ytd-channel-name></ytd-rich-item-renderer>' +
    '<ytd-rich-item-renderer id="mustard"><a href="/watch?v=mustard-one"><img></a><ytd-channel-name><a href="/@mustardchannel">Mustard</a></ytd-channel-name></ytd-rich-item-renderer>' +
    '<ytd-rich-item-renderer id="other"><a href="/watch?v=other"><img></a><ytd-channel-name><a href="/@other">Other</a></ytd-channel-name></ytd-rich-item-renderer>' +
    '</ytd-rich-grid-renderer></ytd-browse><ytd-watch-flexy><ytd-watch-metadata><div id="owner"><a href="/@teded">TED-Ed</a></div></ytd-watch-metadata></ytd-watch-flexy><video></video></ytd-app></body></html>';
  function uploadFixture(path) {
    let decoded = path;
    try { decoded = decodeURIComponent(path); } catch {}
    const handle = decoded.match(/^\/(\@[^/]+)\/videos\/?$/)?.[1]?.toLowerCase();
    const channel = channels.get(handle);
    if (!channel) return fixture;
    const entries = Array.from({ length: 5 }, (_, rank) => {
      const id = String(channel.index * 10 + rank + 1).padStart(11, "0");
      return { richItemRenderer: { content: { lockupViewModel: {
        contentId: id,
        contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
        metadata: { lockupMetadataViewModel: {
          title: { content: channel.handle + " recent " + (rank + 1) },
          metadataRows: [{ metadataParts: [
            { text: { content: "1.2M views" } },
            { text: { content: "2 days ago" } },
          ] }],
        } },
        contentImage: { thumbnailViewModel: { overlays: [{ thumbnailOverlayBadgeViewModel: {
          thumbnailBadges: [{ thumbnailBadgeViewModel: { text: "5:01" } }],
        } }] } },
        rendererContext: { commandContext: { onTap: { innertubeCommand: {
          commandMetadata: { webCommandMetadata: { url: "/watch?v=" + id } },
        } } } },
      } } } };
    });
    const data = {
      metadata: { channelMetadataRenderer: {
        externalId: channel.id,
        title: channel.handle,
        ownerUrls: ["https://www.youtube.com/" + channel.handle],
      } },
      contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: {
        selected: true,
        tabIdentifier: "videos",
        endpoint: {
          commandMetadata: { webCommandMetadata: { url: channel.handle + "/videos" } },
          browseEndpoint: { browseId: channel.id },
        },
        content: { richGridRenderer: { contents: entries } },
      } }] } },
    };
    return "<!doctype html><script>var ytInitialData = " + JSON.stringify(data) + ";</script>";
  }
  const {targetId} = await call("Target.createTarget", {url:"about:blank"});
  const {sessionId: page} = await call("Target.attachToTarget", {targetId, flatten:true});
  let holdHome = false, homeRequest;
  function fulfill(msg) {
    const requestUrl = new URL(msg.params.request.url);
    const body = uploadFixture(requestUrl.pathname);
    return call("Fetch.fulfillRequest", {
      requestId:msg.params.requestId, responseCode:200,
      responseHeaders:[{name:"Content-Type", value:"text/html"}], body:Buffer.from(body).toString("base64"),
    }, msg.sessionId);
  }
  setEventHandler(msg => {
    if (msg.method !== "Fetch.requestPaused") return;
    if (holdHome && msg.params.resourceType === "Document" && new URL(msg.params.request.url).pathname === "/") homeRequest = msg;
    else fulfill(msg).catch(console.error);
  });
  await call("Fetch.enable", {patterns:[{urlPattern:"https://www.youtube.com/*", requestStage:"Request"}]}, page);
  await settings("mode", {profileId:"focus"});
  await settings("youtube", {profileId:"focus", config:{allowVideos:false}});
  await call("Page.navigate", {url:"https://www.youtube.com/watch?v=blocked"}, page);
  async function waitFor(check, message) {
    for (let i = 0; i < 130; i++) {
      if (await check()) return;
      await delay(100);
    }
    assert.fail(message);
  }
  const locks = () => evaluate(popup, "chrome.storage.session.get('countdownTabs').then(s => (s.countdownTabs || []).filter(lock => lock.until > Date.now()))");
  await waitFor(async () => (await locks()).length > 0, "countdown registers its tab lock");
  const lock = (await locks())[0];
  const other = await evaluate(popup, "chrome.tabs.create({url:'about:blank',active:true})");
  await waitFor(() => evaluate(popup, `chrome.tabs.get(${lock.tabId}).then(tab=>tab.active)`), "tabs return during the countdown");
  holdHome = true;
  await waitFor(() => !!homeRequest, "countdown requests Home");
  await delay(1600); // Leave the old blocked document updating while Home is stalled.
  // Chromium can suspend evaluation in the outgoing page during a paused
  // navigation. Inspect the worker's locks and tab state independently.
  assert.deepEqual(await locks(), [], "no renewed tab lock after the deadline");
  for (let i = 0; i < 3; i++) {
    await evaluate(popup, `chrome.tabs.update(${other.id},{active:true})`);
    await delay(300);
    assert.equal(await evaluate(popup, `chrome.tabs.get(${other.id}).then(tab=>tab.active)`), true, "another tab stays active while Home is loading");
  }
  holdHome = false;
  await fulfill(homeRequest);
  await waitFor(() => evaluate(page, "location.pathname==='/'"), "Home navigation finishes");
  console.log("PASS: countdown returns tabs while active, then releases them during a deliberately stalled Home navigation without restarting.");

  await evaluate(popup, `chrome.tabs.update(${lock.tabId},{active:true})`);
  await settings("youtube", {profileId:"focus", config:{allowVideos:false,strictChannels:true, allowedChannels:["@teded","@mustardchannel"]}});
  await delay(800);
  const visible = id => evaluate(page, `getComputedStyle(document.getElementById(${JSON.stringify(id)})).display !== 'none'`);
  for (const id of ["first","nested","second","mustard"]) assert.equal(await visible(id), true, id);
  assert.equal(await visible("duplicate"), false);
  assert.equal(await visible("other"), false);
  await delay(1000);
  assert.equal(await visible("duplicate"), false, "repeated updates keep the duplicate hidden");
  await evaluate(page, "document.querySelector('#duplicate > a').href='/watch?v=ted-three'");
  await delay(700);
  assert.equal(await visible("duplicate"), true, "a recycled card with a different video is restored");
  await evaluate(page, "document.querySelector('#duplicate > a').href='/watch?v=ted-one'; document.querySelector('#first').remove()");
  await delay(700);
  assert.equal(await visible("duplicate"), true, "the next copy is restored when the first card disappears");
  await evaluate(page, "document.querySelector('#second > a').href='/watch?v=ted-one'");
  await delay(700);
  assert.equal(await visible("second"), false);
  await settings("mode", {profileId:"personal"});
  await delay(700);
  assert.equal(await visible("second"), true, "mode switching restores unfiltered recommendations");
  assert.equal(await visible("other"), true);
  console.log("PASS: filtered Home keeps one card per video, preserves nested cards and other approved videos, handles recycled/removed cards and restores the unfiltered mode.");

  await settings("mode", {profileId:"focus"});
  await settings("youtube", {profileId:"focus", config:{
    allowVideos:true,
    strictChannels:true,
    allowedChannels:["@teded", "@mustardchannel", "@other"],
  }});
  await waitFor(
    () => evaluate(page, "document.querySelector('#focusup-curated-home')?.dataset.state === 'ready'"),
    "the curated Home feed loads",
  );
  const counts = await evaluate(page, "(() => { const cards=[...document.querySelectorAll('#focusup-curated-home [data-feed-card]')]; return Object.fromEntries([...new Set(cards.map(card=>card.dataset.channel))].map(channel=>[channel,cards.filter(card=>card.dataset.channel===channel).length])); })()");
  assert.deepEqual(counts, {"@teded":5,"@mustardchannel":5,"@other":5});
  const groupedCounts = await evaluate(page, "[...document.querySelectorAll('#focusup-curated-home [data-channel-group]')].map(group=>[group.dataset.channelGroup,group.querySelectorAll('[data-feed-card]').length])");
  assert.deepEqual(groupedCounts, [["@teded",5],["@mustardchannel",5],["@other",5]]);
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home .focusup-feed-channel-heading')?.textContent.trim()"), "@teded");
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home .focusup-feed-title')?.textContent"), "@teded recent 1");
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home .focusup-feed-duration')?.textContent"), "5:01");
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home .focusup-feed-meta')?.textContent"), "1.2M views · 2 days ago");
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home .focusup-feed-description')"), null);
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home h2')"), null);
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home .focusup-feed-status').hidden"), true);
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home .focusup-feed-navigation').hidden"), true);
  assert.equal(await evaluate(page, "getComputedStyle(document.querySelector('#focusup-curated-home .focusup-feed-channel-heading')).display"), "flex");
  assert.equal(await evaluate(page, "getComputedStyle(document.querySelector('#focusup-curated-home .focusup-feed-title')).fontSize"), "15px");
  await evaluate(page, "document.documentElement.setAttribute('dark','')");
  assert.equal(await evaluate(page, "getComputedStyle(document.querySelector('#focusup-curated-home .focusup-feed-title')).color"), "rgb(241, 241, 241)");
  await evaluate(page, "document.documentElement.removeAttribute('dark')");
  assert.equal(await evaluate(page, "getComputedStyle(document.querySelector('ytd-rich-grid-renderer')).display"), "none");
  console.log("PASS: strict-channel Home shows readable per-channel sections, five videos each, duration badges, and standard metadata.");

  const blockedId = channels.get("@other").id;
  await settings("youtube", {profileId:"focus", config:{
    allowVideos:true,
    strictChannels:true,
    allowedChannels:["@teded", "@mustardchannel", "@other"],
    blockedChannels:[blockedId],
  }});
  await waitFor(
    () => evaluate(page, "document.querySelector('#focusup-curated-home')?.dataset.state === 'ready' && document.querySelectorAll('#focusup-curated-home [data-feed-card]').length === 10"),
    "blocked channels are omitted from the curated Home feed",
  );
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home [data-channel=\\\"@other\\\"]') === null"), true);

  await settings("youtube", {profileId:"focus", config:{
    allowVideos:true,
    hideHome:true,
    strictChannels:true,
    allowedChannels:["@teded", "@mustardchannel"],
  }});
  await delay(400);
  assert.equal(await evaluate(page, "document.querySelector('#focusup-curated-home') === null"), true);
  assert.equal(await evaluate(page, "document.documentElement.classList.contains('focusup-home')"), true);
  await settings("mode", {profileId:"personal"});
  await delay(500);
  assert.equal(await evaluate(page, "document.documentElement.classList.contains('focusup-curated-home')"), false);
  console.log("PASS: blocked-channel priority is preserved, Hide Home overrides the curated feed, and the feed is removed on mode change.");
}
