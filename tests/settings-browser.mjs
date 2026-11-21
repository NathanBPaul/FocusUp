import assert from "node:assert/strict";

export async function testSettings({ call, evaluate, settings, delay, extension, setEventHandler }) {
  async function waitFor(session, expression, expected) {
    for (let attempt = 0; attempt < 50; attempt++) {
      if ((await evaluate(session, expression)) === expected) return;
      await delay(150);
    }
    assert.equal(await evaluate(session, expression), expected, `Timed out waiting for: ${expression}`);
  }
  const baseline = await settings("get");
  const { targetId } = await call("Target.createTarget", { url: extension + "/settings/youtube.html" });
  const { sessionId: ui } = await call("Target.attachToTarget", { targetId, flatten: true });
  await waitFor(ui, "document.querySelector('fieldset')?.disabled", false);
  const beforeTabs = (await call("Target.getTargets")).targetInfos.filter((target) => target.type === "page").length;
  for (const [file, heading] of [["instagram.html", "Manage Instagram"], ["youtube.html", "Manage YouTube"]]) {
    assert.equal(await evaluate(ui, "document.querySelectorAll('.page-nav a').length"), 2);
    await evaluate(ui, `document.querySelector('.page-nav a[href="${file}"]').click()`);
    await waitFor(ui, "document.querySelector('h1')?.textContent", heading);
    await waitFor(ui, "document.querySelector('fieldset')?.disabled", false);
  }
  const afterTabs = (await call("Target.getTargets")).targetInfos.filter((target) => target.type === "page").length;
  assert.equal(afterTabs, beforeTabs);

  // Old saved exceptions must not bypass either content adapter after this update.
  await evaluate(ui, "chrome.storage.local.set({allowedDomains:{focus:['youtube.com','instagram.com']}})");
  await settings("mode", { profileId: "focus" });
  await settings("youtube", { profileId: "focus", config: { allowVideos: false } });
  await settings("instagram", { profileId: "focus", config: { reels: "block" } });
  await settings("youtube", { profileId: "personal", config: {} });
  await settings("instagram", { profileId: "personal", config: {} });
  const { targetId: siteId } = await call("Target.createTarget", { url: "about:blank" });
  const { sessionId: site } = await call("Target.attachToTarget", { targetId: siteId, flatten: true });
  const fixture = '<!doctype html><html><body><ytd-app><ytd-watch-flexy video-id="test"></ytd-watch-flexy></ytd-app><main><article><a href="/reel/one/">Reel</a><video></video></article></main></body></html>';
  setEventHandler((message) => {
    if (message.method === "Fetch.requestPaused") {
      call("Fetch.fulfillRequest", {
        requestId: message.params.requestId,
        responseCode: 200,
        responseHeaders: [{ name: "Content-Type", value: "text/html" }],
        body: Buffer.from(fixture).toString("base64"),
      }, message.sessionId).catch(console.error);
    }
  });
  await call("Fetch.enable", {
    patterns: ["https://www.youtube.com/*", "https://www.instagram.com/*"].map((urlPattern) => ({
      urlPattern, resourceType: "Document", requestStage: "Request",
    })),
  }, site);
  for (const [url, gate] of [
    ["https://www.youtube.com/watch?v=test", "#focusup-gate"],
    ["https://www.instagram.com/reel/one/", "#focusup-instagram-gate"],
  ]) {
    await call("Page.navigate", { url }, site);
    const expression = `!!document.querySelector('${gate}')`;
    await waitFor(site, expression, true);
    await settings("mode", { profileId: "personal" });
    await waitFor(site, expression, false);
    await settings("mode", { profileId: "focus" });
    await waitFor(site, expression, true);
  }
  await call("Fetch.disable", {}, site);
  setEventHandler(() => {});
  for (const profileId of ["focus", "personal"]) {
    await settings("youtube", { profileId, config: baseline.youtube[profileId] });
    await settings("instagram", { profileId, config: baseline.instagram[profileId] });
  }
  await settings("mode", { profileId: baseline.activeProfileId });
  await evaluate(ui, "chrome.storage.local.remove('allowedDomains')");
  console.log("PASS: YouTube/Instagram settings links stay in the same tab; old website exceptions cannot bypass either adapter; mode changes apply correctly.");
}
