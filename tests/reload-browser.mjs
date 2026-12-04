import assert from "node:assert/strict";

export async function testReload({ call, evaluate, delay, workerSession, extension, setEventHandler }) {
  await evaluate(workerSession, `chrome.storage.local.set({
    activeProfileId: 'focus',
    blockedDomains: { focus: ['example.com'], personal: [] },
    youtube: { focus: {
      shorts: 'block', strictChannels: true, hideHome: true,
      allowedChannels: ['@MustardChannel', 'bad display name', 'https://www.youtube.com/@MustardLongHaul/videos'],
      blockedChannels: ['@Other', null]
    } }
  })`);
  const extensionId = extension.split("/").at(-1);
  const { targetId: managerId } = await call("Target.createTarget", { url: "chrome://extensions/" });
  const { sessionId: manager } = await call("Target.attachToTarget", { targetId: managerId, flatten: true });
  await delay(500);
  // Match the user's unpacked-extension setup before testing Reload.
  await evaluate(manager, "chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true})");
  async function errors() {
    return evaluate(manager, `new Promise(resolve => chrome.developerPrivate.getExtensionsInfo(
      {includeDisabled:true, includeTerminated:true}, infos => {
        const info = infos.find(item => item.id === ${JSON.stringify(extensionId)});
        resolve({found:!!info, state:info?.state, disableReasons:info?.disableReasons, runtime:info?.runtimeErrors || [], manifest:info?.manifestErrors || []});
      }))`);
  }
  const before = await errors();
  assert.equal(before.found, true, "extension registered in the browser");
  assert.deepEqual(before.runtime, []);
  assert.deepEqual(before.manifest, []);
  for (let pass = 0; pass < 2; pass++) {
    let currentWorker = workerSession;
    if (pass) {
      const { targetInfos } = await call("Target.getTargets");
      const worker = targetInfos.find(target => target.type === "service_worker" && target.url === extension + "/src/background.js");
      assert.ok(worker);
      ({ sessionId: currentWorker } = await call("Target.attachToTarget", { targetId: worker.targetId, flatten: true }));
    }
    await evaluate(currentWorker, "setTimeout(() => chrome.runtime.reload(), 50); true");
    await delay(1500);
    const { targetId } = await call("Target.createTarget", { url: extension + "/popup/popup.html" });
    const { sessionId: popup } = await call("Target.attachToTarget", { targetId, flatten: true });
    let ready = false;
    for (let i = 0; i < 40; i++) {
      ready = await evaluate(popup, "document.querySelector('#status')?.dataset.state === 'ready'");
      if (ready) break;
      await delay(100);
    }
    const state = await evaluate(popup, "({url:location.href,status:document.querySelector('#status')?.textContent,html:document.body?.innerText.slice(0,500)})");
    assert.equal(ready, true, "popup initializes after extension reload: " + JSON.stringify({state, errors: await errors()}));
    const saved = await evaluate(popup, "chrome.runtime.sendMessage({type:'focusup-settings',action:'get'})");
    assert.equal(saved.ok, true);
    assert.equal(saved.settings.youtube.focus.shorts, "block");
    assert.equal(saved.settings.youtube.focus.strictChannels, true);
    assert.equal(saved.settings.youtube.focus.hideHome, true);
    assert.deepEqual(saved.settings.youtube.focus.allowedChannels, ["@mustardchannel", "@mustardlonghaul"]);
    assert.deepEqual(saved.settings.youtube.focus.blockedChannels, ["@other"]);
    const rules = await evaluate(popup, "chrome.declarativeNetRequest.getDynamicRules()");
    assert.deepEqual(rules[0].condition.requestDomains, ["example.com"]);
    const rejected = await evaluate(popup, "chrome.runtime.sendMessage({type:'focusup-settings',action:'youtube',profileId:'focus',config:{allowedChannels:['display name']}})");
    assert.equal(rejected.ok, false);
    assert.match(rejected.error, /@handle/);
    const { targetId: youtubeId } = await call("Target.createTarget", { url: "about:blank" });
    const { sessionId: youtube } = await call("Target.attachToTarget", { targetId: youtubeId, flatten: true });
    const fixture = '<!doctype html><html><body><ytd-app><ytd-masthead><input aria-label="Search"></ytd-masthead><ytd-page-manager>Home feed</ytd-page-manager><ytd-rich-section-renderer id="shorts"><yt-shelf-header-layout><span class="yt-shelf-header-layout-wiz__title">Shorts</span></yt-shelf-header-layout></ytd-rich-section-renderer><ytd-watch-flexy><ytd-watch-metadata><div id="owner"><a href="/@MustardChannel/videos">Mustard</a></div></ytd-watch-metadata></ytd-watch-flexy></ytd-app></body></html>';
    setEventHandler(msg => {
      if (msg.method !== "Fetch.requestPaused") return;
      call("Fetch.fulfillRequest", {
        requestId: msg.params.requestId, responseCode: 200,
        responseHeaders: [{name:"Content-Type", value:"text/html"}],
        body: Buffer.from(fixture).toString("base64"),
      }, msg.sessionId).catch(console.error);
    });
    await call("Fetch.enable", { patterns: [{urlPattern:"https://www.youtube.com/*", requestStage:"Request"}] }, youtube);
    await call("Page.navigate", {url:"https://www.youtube.com/"}, youtube);
    await delay(700);
    assert.equal(await evaluate(youtube, "document.documentElement.classList.contains('focusup-home')"), true, "saved Home restriction still applies");
    assert.equal(await evaluate(youtube, "getComputedStyle(document.querySelector('#shorts')).display"), "none");
    await evaluate(youtube, "history.pushState({}, '', '/watch?v=reload-test')");
    await delay(700);
    assert.equal(await evaluate(youtube, "!!document.querySelector('#focusup-gate')"), false, "valid approved channel loads despite another invalid saved entry");
    assert.equal(await evaluate(youtube, "document.documentElement.classList.contains('focusup-checking')"), false);
    await call("Target.closeTarget", {targetId:youtubeId});
    const report = await errors();
    assert.deepEqual(report.runtime, [], JSON.stringify(report.runtime));
    assert.deepEqual(report.manifest, [], JSON.stringify(report.manifest));
  }
  console.log("PASS: two extension reloads with malformed saved channels; popup, website rules, valid restrictions and user validation survive with no browser extension errors.");
}
