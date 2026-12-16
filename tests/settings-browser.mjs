import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function testSettings({ call, evaluate, settings, delay, extension, setEventHandler }) {
  async function waitFor(session, expression, expected) {
    for (let attempt = 0; attempt < 50; attempt++) {
      if ((await evaluate(session, expression)) === expected) return;
      await delay(150);
    }
    assert.equal(await evaluate(session, expression), expected, `Timed out waiting for: ${expression}`);
  }
  const baseline = await settings("get");
  await settings("mode", { profileId: "focus" });
  await settings("youtube", { profileId: "focus", config: { shorts: "first", hideHome: true, hideRelated: true, hideSidebar: true } });
  const { targetId } = await call("Target.createTarget", { url: extension + "/settings/youtube.html" });
  const { sessionId: ui } = await call("Target.attachToTarget", { targetId, flatten: true });
  await waitFor(ui, "document.querySelector('fieldset')?.disabled", false);
  assert.equal(await evaluate(ui, "!!document.querySelector('[name=allowSearch]')"), false);
  assert.equal(await evaluate(ui, "!!document.querySelector('[name=hideComments]')"), true);
  assert.equal(await evaluate(ui, "document.querySelector('[name=strictChannels]').disabled"), true);
  assert.equal(await evaluate(ui, "document.querySelector('#approved-channels-required').hidden"), false);
  assert.equal(await evaluate(ui, "document.querySelector('[name=hideRelated]').parentElement.textContent.includes('automatically')"), true);
  assert.equal(await evaluate(ui, "document.querySelector('[name=hideHome]').parentElement.textContent.includes('topic suggestions')"), true);
  assert.equal(await evaluate(ui, "document.querySelector('[name=hideSidebar]').parentElement.textContent.includes('entire sidebar')"), true);
  await call("Emulation.setDeviceMetricsOverride", { width: 1360, height: 1100, deviceScaleFactor: 1, mobile: false }, ui);
  async function capture(name) {
    if (!process.env.FOCUSUP_CAPTURE_DIR) return;
    await mkdir(process.env.FOCUSUP_CAPTURE_DIR, { recursive: true });
    const shot = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }, ui);
    await writeFile(join(process.env.FOCUSUP_CAPTURE_DIR, name + ".png"), Buffer.from(shot.data, "base64"));
  }
  await capture("youtube-sage-paper");
  assert.equal(await evaluate(ui, "document.querySelector('#channel-rules').open"), false);
  await evaluate(ui, "document.querySelector('[name=shorts][value=block]').click();document.querySelector('[name=hideHome]').click()");
  assert.equal(await evaluate(ui, "document.querySelector('#status').dataset.state"), "dirty");
  await evaluate(ui, "document.querySelector('#save').click()");
  await waitFor(ui, "document.querySelector('#status').textContent", "Your YouTube settings have been saved.");
  assert.equal((await settings("get")).youtube.focus.shorts, "block");
  assert.equal((await settings("get")).youtube.focus.hideHome, false);
  assert.deepEqual((await settings("get")).youtube.personal, baseline.youtube.personal);
  await evaluate(ui, "document.querySelector('[name=edit-mode][value=personal]').click()");
  assert.equal(await evaluate(ui, "document.querySelector('#profile').value"), "personal");
  assert.equal((await settings("get")).activeProfileId, "focus");
  await evaluate(ui, "document.querySelector('[name=hideHome]').click();document.querySelector('#reload').click()");
  await waitFor(ui, "document.querySelector('#status').textContent", "Personal Mode settings loaded.");
  assert.equal(await evaluate(ui, "document.querySelector('#profile').value"), "personal");
  assert.equal(await evaluate(ui, "document.querySelector('[name=hideHome]').checked"), baseline.youtube.personal.hideHome);
  await evaluate(ui, "document.querySelector('[name=edit-mode][value=focus]').click();document.querySelector('#channel-rules').open=true;document.querySelector('[name=allowedChannels]').value='Invalid Name';document.querySelector('#save').click()");
  await waitFor(ui, "document.querySelector('#status').dataset.state", "error");
  assert.equal(await evaluate(ui, "document.querySelector('#channel-rules').open"), true);
  await evaluate(ui, "document.querySelector('[name=allowedChannels]').value='@Study';document.querySelector('[name=allowedChannels]').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[name=strictChannels]').click();document.querySelector('#save').click()");
  await waitFor(ui, "document.querySelector('#status').textContent", "Your YouTube settings have been saved.");
  assert.deepEqual((await settings("get")).youtube.focus.allowedChannels, ["@study"]);
  assert.equal((await settings("get")).youtube.focus.strictChannels, true);
  await evaluate(ui, "document.querySelector('[name=allowedChannels]').value='';document.querySelector('[name=allowedChannels]').dispatchEvent(new Event('input',{bubbles:true}))");
  assert.equal(await evaluate(ui, "document.querySelector('[name=strictChannels]').disabled"), true);
  assert.equal(await evaluate(ui, "document.querySelector('[name=strictChannels]').checked"), false);
  const beforeTabs = (await call("Target.getTargets")).targetInfos.filter((target) => target.type === "page").length;
  for (const [file, heading] of [["instagram.html", "Instagram settings"], ["youtube.html", "YouTube settings"]]) {
    await evaluate(ui, `document.querySelector('.page-nav a[href="${file}"]').click()`);
    await waitFor(ui, "document.querySelector('h1')?.textContent", heading);
    await waitFor(ui, "document.querySelector('fieldset')?.disabled", false);
    if (file === "instagram.html") {
      await evaluate(ui, "document.querySelector('[name=reels][value=limit]').click()");
      assert.equal(await evaluate(ui, "document.querySelector('#reel-limit-row').hidden"), false);
      await evaluate(ui, "document.querySelector('[data-step=\"1\"]').click();document.querySelector('[name=blockExplore]').click();document.querySelector('[name=hideFeed]').click();document.querySelector('#save').click()");
      await waitFor(ui, "document.querySelector('#status').textContent", "Your Instagram settings have been saved.");
      const config = (await settings("get")).instagram.focus;
      assert.equal(config.reels, "limit");
      assert.equal(config.reelLimit, baseline.instagram.focus.reelLimit + 1);
      await capture("instagram-sage-paper");
      await call("Page.reload", {}, ui);
      await waitFor(ui, "document.querySelector('fieldset')?.disabled", false);
      assert.equal(await evaluate(ui, "document.querySelector('[name=reels]:checked').value"), "limit");
      await evaluate(ui, "document.querySelector('[name=reels][value=block]').click()");
      assert.equal(await evaluate(ui, "document.querySelector('#reel-limit-row').hidden"), true);
    }
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, ui);
    assert.equal(await evaluate(ui, "document.documentElement.scrollWidth <= innerWidth"), true, `${file} overflows on mobile`);
    if (file === "youtube.html") {
      await evaluate(ui, "document.querySelector('#channel-rules').open=true");
      assert.equal(await evaluate(ui, "document.documentElement.scrollWidth <= innerWidth"), true);
    }
    await call("Emulation.setDeviceMetricsOverride", { width: 320, height: 844, deviceScaleFactor: 1, mobile: true }, ui);
    assert.equal(await evaluate(ui, "document.documentElement.scrollWidth <= innerWidth"), true, `${file} overflows at 320px`);
    for (const region of [".page-nav", ".mode-options"]) {
      const studyLink = `document.querySelector('${region} a[href="study.html"]')`;
      assert.equal(await evaluate(ui, `${studyLink}?.textContent`), "Study Mode");
      await evaluate(ui, `${studyLink}.click()`);
      await waitFor(ui, "document.querySelector('.page-nav [aria-current=page]')?.textContent", "Study Mode");
      await waitFor(ui, "document.querySelector('#study-apply')?.disabled", false);
      assert.equal(await evaluate(ui, "document.documentElement.scrollWidth <= innerWidth"), true, "Study settings overflow at 320px");
      assert.equal((await settings("get")).activeProfileId, "focus");
      await evaluate(ui, `document.querySelector('.page-nav a[href="${file}"]').click()`);
      await waitFor(ui, "document.querySelector('h1')?.textContent", heading);
      await waitFor(ui, "document.querySelector('fieldset')?.disabled", false);
    }
    await call("Emulation.setDeviceMetricsOverride", { width: 1360, height: 1100, deviceScaleFactor: 1, mobile: false }, ui);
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
    const expression = `!!document.querySelector('${gate}') || !!document.querySelector('#focusup-reels-block-overlay')`;
    await waitFor(site, expression, true);
    await settings("mode", { profileId: "personal" });
    await waitFor(site, expression, false);
    await settings("mode", { profileId: "focus" });
    // Reel blocking returns Home, so revisit the blocked destination after switching back.
    await call("Page.navigate", { url }, site);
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
  console.log("PASS: Sage & Paper saves, per-mode editing, restore, channel validation, Reel stepper, reload persistence, responsive layout, and same-tab navigation. Old exceptions cannot bypass either adapter.");
}
