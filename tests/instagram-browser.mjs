import assert from "node:assert/strict";

export async function testInstagram({
  call,
  evaluate,
  settings,
  delay,
  extension,
  setEventHandler,
  live = false,
}) {
  const fixture =
    '<!doctype html><html><body><nav><a href="/direct/inbox/">Messages</a></nav><main><article><header><a href="/nasa/">NASA</a></header><a class="permalink" href="/p/one/">Post</a><video></video><p>Post content</p></article></main></body></html>';
  const { targetId } = await call("Target.createTarget", { url: "about:blank" });
  const { sessionId: page } = await call("Target.attachToTarget", { targetId, flatten: true });
  setEventHandler((message) => {
    if (message.method === "Fetch.requestPaused") {
      call(
        "Fetch.fulfillRequest",
        {
          requestId: message.params.requestId,
          responseCode: 200,
          responseHeaders: [{ name: "Content-Type", value: "text/html" }],
          body: Buffer.from(fixture).toString("base64"),
        },
        message.sessionId,
      ).catch(console.error);
    }
  });
  await call(
    "Fetch.enable",
    {
      patterns: [
        {
          urlPattern: "https://www.instagram.com/*",
          resourceType: "Document",
          requestStage: "Request",
        },
      ],
    },
    page,
  );
  await settings("mode", { profileId: "focus" });
  await call("Page.navigate", { url: "https://www.instagram.com/p/one/" }, page);
  await delay(1000);
  const reason = () =>
    evaluate(page, "document.querySelector('#focusup-instagram-reason')?.textContent || ''");
  async function configure(config) {
    await settings("instagram", { profileId: "focus", config });
    await delay(1000);
  }
  async function route(path) {
    await evaluate(
      page,
      `history.pushState({},'',${JSON.stringify(path)});document.querySelector('.permalink').href=${JSON.stringify(path)}`,
    );
    await delay(1000);
  }
  await settings("mode", { profileId: "personal" });
  await delay(1000);
  assert.equal(await reason(), "");
  await settings("mode", { profileId: "focus" });
  await delay(1000);
  await configure({ blockExplore: true });
  await route("/explore/");
  assert.match(await reason(), /Explore/);
  await call("Page.reload", {}, page);
  await delay(1000);
  assert.match(await reason(), /Explore/);
  await configure({ reels: "block" });
  await route("/reel/one/");
  assert.equal(await evaluate(page, "location.pathname"), "/reel/one/");
  assert.equal(await evaluate(page, "!!document.querySelector('#focusup-reels-block-overlay')"), true);
  const reelNumbers = () => evaluate(page, "(() => { const screen = document.querySelector('#focusup-reels-block-overlay'); if (!screen) return null; return [screen.querySelector('.focusup-block-number').textContent, screen.querySelector('.focusup-block-ghost').textContent, screen.querySelector('.focusup-block-redirect').textContent.match(/\\d+/)?.[0]]; })()");
  const firstCount = await reelNumbers();
  assert.ok(firstCount.every(value => value === firstCount[0]), JSON.stringify(firstCount));
  await delay(1100);
  const nextCount = await reelNumbers();
  assert.ok(nextCount.every(value => value === nextCount[0]), JSON.stringify(nextCount));
  assert.ok(Number(nextCount[0]) < Number(firstCount[0]));
  await delay(8500);
  assert.equal(await evaluate(page, "location.pathname"), "/");
  assert.equal(await evaluate(page, "!!document.querySelector('#focusup-reels-block-overlay')"), false);
  await configure({ reels: "allow" });
  await route("/nasa/reels/");
  await configure({ reels: "block" });
  assert.match(await reason(), /Reels are blocked/);
  await configure({ reels: "allow" });
  await route("/reel/one/");
  await configure({ reels: "limit", reelLimit: 1 });
  assert.equal(await reason(), "");
  await evaluate(page, "document.dispatchEvent(new WheelEvent('wheel', {deltaY: 20, bubbles:true, cancelable:true}))");
  await delay(300);
  assert.equal(await evaluate(page, "!!document.querySelector('#focusup-reels-block-overlay')"), true);
  await configure({ reels: "allow" });
  await route("/direct/inbox/");
  assert.equal(await reason(), "");
  assert.notEqual(await evaluate(page, "getComputedStyle(document.querySelector('main')).display"), "none");
  await route("/reel/two/");
  await configure({ reels: "limit", reelLimit: 2 });
  await route("/reel/three/");
  assert.equal(await reason(), "");
  await route("/reel/four/");
  assert.match(await reason(), /limit of 2 Reels/);
  await route("/reels/");
  assert.match(await reason(), /can't be identified/);
  await configure({ reels: "allow" });
  assert.equal(await reason(), "");
  assert.notEqual(
    await evaluate(page, "getComputedStyle(document.querySelector('.permalink')).display"),
    "none",
  );
  await configure({ hideFeed: true });
  await route("/");
  assert.equal(
    await evaluate(page, "getComputedStyle(document.querySelector('main')).display"),
    "none",
  );
  assert.notEqual(
    await evaluate(page, "getComputedStyle(document.querySelector('nav')).display"),
    "none",
  );
  await route("/direct/t/thread/");
  assert.notEqual(
    await evaluate(page, "getComputedStyle(document.querySelector('main')).display"),
    "none",
  );
  await configure({
    reels: "block",
    blockExplore: true,
    hideFeed: true,
  });
  assert.equal(await reason(), ""); // Messaging stays accessible under all restrictions.
  await route("/nasa/");
  assert.equal(await reason(), "");
  await route("/direct/inbox/");
  assert.equal(await reason(), "");
  assert.notEqual(
    await evaluate(page, "getComputedStyle(document.querySelector('article')).display"),
    "none",
  );
  await configure({});
  assert.equal(await reason(), "");
  await route("/");
  assert.notEqual(
    await evaluate(page, "getComputedStyle(document.querySelector('main')).display"),
    "none",
  );
  // Settings UI: per-mode save, validation, restore, and unchanged YouTube settings.
  const before = await settings("get");
  const { targetId: settingsId } = await call("Target.createTarget", {
    url: extension + "/settings/instagram.html",
  });
  const { sessionId: ui } = await call("Target.attachToTarget", {
    targetId: settingsId,
    flatten: true,
  });
  await delay(700);
  assert.equal(await evaluate(ui, "document.querySelector('h1').textContent"), "Instagram settings");
  await evaluate(
    ui,
    "document.querySelector('[name=blockExplore]').checked=true;document.querySelector('#config').requestSubmit()",
  );
  await delay(700);
  assert.match(
    await evaluate(ui, "document.querySelector('#status').textContent"),
    /have been saved/,
  );
  assert.equal((await settings("get")).instagram.focus.blockExplore, true);
  assert.equal((await settings("get")).instagram.personal.blockExplore, false);
  assert.deepEqual((await settings("get")).youtube, before.youtube);
  await evaluate(
    ui,
    "document.querySelector('[name=blockExplore]').checked=false;document.querySelector('#reload').click()",
  );
  await delay(700);
  assert.equal(await evaluate(ui, "document.querySelector('[name=blockExplore]').checked"), true);
  await evaluate(
    ui,
    "document.querySelector('#profile').value='personal';document.querySelector('#profile').dispatchEvent(new Event('change'))",
  );
  assert.match(
    await evaluate(ui, "document.querySelector('#active').textContent"),
    /switch to Personal Mode/,
  );
  assert.equal(await evaluate(ui, "document.querySelector('[name=blockExplore]').checked"), false);
  // Whole-domain blocking wins over all adapter controls.
  await settings("add", { profileId: "focus", domain: "instagram.com" });
  const { targetId: blockedId } = await call("Target.createTarget", {
    url: "https://www.instagram.com/reel/one/",
  });
  const { sessionId: blocked } = await call("Target.attachToTarget", {
    targetId: blockedId,
    flatten: true,
  });
  await delay(700);
  assert.match(await evaluate(blocked, "location.href"), /blocked\/blocked.html/);
  await settings("remove", { profileId: "focus", domain: "instagram.com" });
  await configure({});
  setEventHandler(() => {});
  console.log(
    "PASS: Instagram browser fixtures: Reel limits/all/off, Explore, feed hiding/restoration, messaging routes, per-mode settings, reload, validation, and whole-domain precedence.",
  );
  if (live) {
    const { targetId: liveId } = await call("Target.createTarget", {
      url: "https://www.instagram.com/nasa/",
    });
    const { sessionId: livePage } = await call("Target.attachToTarget", {
      targetId: liveId,
      flatten: true,
    });
    await delay(10000);
    const report = await evaluate(
      livePage,
      "({url:location.href,title:document.title,main:!!document.querySelector('main'),reason:document.querySelector('#focusup-instagram-reason')?.textContent || ''})",
    );
    console.log("LIVE Instagram:", JSON.stringify(report));
  }
}
