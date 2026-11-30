import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const root = process.cwd();
const profile = await mkdtemp(join(tmpdir(), "focusup-live-block-"));
const browser = spawn(process.env.FOCUSUP_BROWSER || "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe", [
  "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--remote-debugging-port=0", "--user-data-dir=" + profile,
  "--disable-extensions-except=" + root, "--load-extension=" + root, "about:blank",
], { windowsHide: true, stdio: "ignore" });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;
try {
  let endpoint;
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      const port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0];
      endpoint = (await (await fetch("http://127.0.0.1:" + port + "/json/version")).json()).webSocketDebuggerUrl;
      break;
    } catch { await delay(250); }
  }
  if (!endpoint) throw new Error("Brave did not start");
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const response = JSON.parse(event.data);
    if (!response.id) return;
    const task = pending.get(response.id);
    pending.delete(response.id);
    response.error ? task.reject(new Error(JSON.stringify(response.error))) : task.resolve(response.result);
  };
  function call(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      setTimeout(() => { if (pending.delete(id)) reject(new Error("Timed out: " + method)); }, 12000).unref();
    });
  }
  async function evaluate(sessionId, expression) {
    const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  let worker;
  for (let attempt = 0; attempt < 50; attempt++) {
    worker = (await call("Target.getTargets")).targetInfos.find(target => target.type === "service_worker" && target.url.endsWith("/src/background.js"));
    if (worker) break;
    await delay(200);
  }
  if (!worker) throw new Error("FocusUp did not load");
  const extension = worker.url.split("/").slice(0, 3).join("/");
  const popupTarget = await call("Target.createTarget", { url: extension + "/popup/popup.html" });
  const popup = (await call("Target.attachToTarget", { targetId: popupTarget.targetId, flatten: true })).sessionId;
  await call("Runtime.enable", {}, popup);
  for (let attempt = 0; attempt < 30; attempt++) {
    if (await evaluate(popup, "document.querySelector('#status')?.dataset.state === 'ready'")) break;
    await delay(100);
  }
  for (const settings of [
    { type: "focusup-settings", action: "mode", profileId: "focus" },
    { type: "focusup-settings", action: "youtube", profileId: "focus", config: { shorts: "block" } },
  ]) {
    const result = await evaluate(popup, "chrome.runtime.sendMessage(" + JSON.stringify(settings) + ")");
    if (!result.ok) throw new Error(JSON.stringify(result));
  }

  const target = await call("Target.createTarget", { url: "about:blank" });
  const page = (await call("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
  await call("Runtime.enable", {}, page);
  await call("Page.enable", {}, page);
  await call('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'no-preference'}]}, page);
  await call("Emulation.setDeviceMetricsOverride", { width: 1812, height: 825, deviceScaleFactor: 1, mobile: false }, page);
  await call("Page.navigate", { url: process.env.FOCUSUP_SHORTS_URL || "https://www.youtube.com/shorts/RTo6vPhDaDQ" }, page);
  let report;
  for (let attempt = 0; attempt < 50; attempt++) {
    report = await evaluate(page, `(() => {
      const screen = document.querySelector('#focusup-shorts-cooldown');
      const inner = screen?.shadowRoot?.querySelector('.focusup-block-screen') || screen;
      return { url: location.href, title: document.title, visible: !!screen,
        background: inner ? getComputedStyle(inner).backgroundImage : null,
        heading: inner?.querySelector('.focusup-block-heading')?.textContent || '',
        layout: inner ? getComputedStyle(inner.querySelector('.focusup-block-body')).display : null,
        pageOverflow: getComputedStyle(document.documentElement).overflow,
        bodyOverflow: document.body ? getComputedStyle(document.body).overflow : null,
        bounds: inner?.getBoundingClientRect().toJSON() || null,
      };
    })()`);
    if (report.visible && report.bodyOverflow) break;
    await delay(200);
  }
  const captureSecond = Number(process.env.FOCUSUP_CAPTURE_SECOND);
  if (Number.isInteger(captureSecond) && captureSecond >= 1 && captureSecond <= 10) {
    let displayedSecond;
    for (let attempt = 0; attempt < 120; attempt++) {
      displayedSecond = Number(await evaluate(page, "document.querySelector('#focusup-shorts-cooldown .focusup-block-number')?.textContent"));
      if (displayedSecond === captureSecond) break;
      if (displayedSecond > 0 && displayedSecond < captureSecond) break;
      await delay(75);
    }
    assert.equal(displayedSecond, captureSecond, `Missed ${captureSecond} on the live countdown`);
  }
  await mkdir(join(root, ".test-captures"), { recursive: true });
  const screenshot = await call("Page.captureScreenshot", { format: "png" }, page);
  const output = join(root, ".test-captures", captureSecond ? `live-shorts-screen-${captureSecond}.png` : "live-shorts-screen.png");
  await writeFile(output, Buffer.from(screenshot.data, "base64"));
  assert.equal(report.visible, true, "FocusUp's blocking screen did not appear on the live Shorts page");
  assert.equal(report.background, "linear-gradient(112deg, rgb(96, 59, 49) 0px, rgb(96, 59, 49) 57%, rgb(137, 155, 132) 57%, rgb(137, 155, 132) 100%)");
  assert.equal(report.layout, "grid");
  assert.equal(report.pageOverflow, "hidden");
  assert.equal(report.bodyOverflow, "hidden");
  assert.equal(report.bounds.width, 1812);
  const motion = await evaluate(page, `(() => {
    const board = document.querySelector('.focusup-block-timer');
    const progress = document.querySelector('.focusup-block-progress');
    return { animation: getComputedStyle(board).animationName,
      transform: getComputedStyle(board).transform,
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      progress: Number(getComputedStyle(progress).getPropertyValue('--focusup-progress')) };
  })()`);
  console.log(JSON.stringify({ motion }));
  assert.equal(motion.animation, 'focusup-board-sway');
  assert.ok(motion.progress > 0 && motion.progress < 1);
  console.log(JSON.stringify({ ...report, screenshot: output }));
  if (process.argv.includes("--tab-return")) {
    async function waitFor(expression, message) {
      for (let attempt = 0; attempt < 80; attempt++) {
        if (await evaluate(popup, expression)) return;
        await delay(100);
      }
      assert.fail(message);
    }
    await waitFor("chrome.storage.session.get('countdownTabs').then(s => s.countdownTabs?.length > 0)", "Shorts did not register its countdown tab");
    await call("Page.reload", {}, page);
    await waitFor("chrome.storage.session.get('countdownTabs').then(s => s.countdownTabs?.length > 0)", "Reload erased the countdown's tab return");
    const lock = await evaluate(popup, "chrome.storage.session.get('countdownTabs').then(s => s.countdownTabs[0])");
    const other = await evaluate(popup, "chrome.tabs.create({url:'about:blank', active:true})");
    await waitFor(`chrome.tabs.get(${lock.tabId}).then(tab => tab.active)`, "Switching tabs did not return to the Shorts countdown");
    await delay(Math.max(0, lock.until - Date.now()) + 300);
    await evaluate(popup, `chrome.tabs.update(${other.id}, {active:true})`);
    await delay(250);
    assert.equal(await evaluate(popup, `chrome.tabs.get(${other.id}).then(tab => tab.active)`), true, "Tabs were still trapped after countdown expiry");

    const website = await evaluate(popup, "chrome.tabs.create({url:chrome.runtime.getURL('blocked/blocked.html?domain=example.com&mode=focus'), active:true})");
    await waitFor(`chrome.storage.session.get('countdownTabs').then(s => s.countdownTabs?.some(lock => lock.tabId === ${website.id}))`, "Website block did not register its countdown tab");
    await evaluate(popup, `chrome.tabs.update(${other.id}, {active:true})`);
    await waitFor(`chrome.tabs.get(${website.id}).then(tab => tab.active)`, "Switching tabs did not return to the website countdown");
    await evaluate(popup, `chrome.tabs.remove(${website.id})`);
    await waitFor(`chrome.storage.session.get('countdownTabs').then(s => !s.countdownTabs?.some(lock => lock.tabId === ${website.id}))`, "Closing the blocked tab did not release its countdown");
    console.log("PASS: live Shorts and website countdowns return to their tab, release at expiry, and clear on close.");
  }
  const preview = await call('Target.createTarget', { url: extension + '/blocked/blocked.html?domain=example.com&mode=focus' });
  const design = (await call('Target.attachToTarget', {targetId:preview.targetId, flatten:true})).sessionId;
  await call('Page.enable', {}, design);
  await call('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'no-preference'}]}, design);
  await delay(300);
  for (const [width, height] of [[1440,900], [1366,768], [390,844], [1000,600]]) {
    await call('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false}, design);
    await delay(200);
    const layout = await evaluate(design, `(() => {
      const board = document.querySelector('.focusup-block-timer');
      const animation = board.getAnimations().find(item => item.animationName === 'focusup-board-sway');
      animation.pause();
      const positions = [0, 1800].map(time => {
        animation.currentTime = time;
        const {left, top, right, bottom} = board.getBoundingClientRect();
        return [left, top, right, bottom];
      });
      const footer = document.querySelector('.focusup-block-footer').getBoundingClientRect();
      return {positions, footer:footer.bottom,
        align:getComputedStyle(document.querySelector('.focusup-block-number')).textAlign,
        color:getComputedStyle(board).backgroundColor,
        text:document.querySelector('.focusup-block-timer-label').textContent};
    })()`);
    assert.equal(layout.color, 'rgb(242, 236, 223)');
    assert.equal(layout.text, 'Heading back in');
    assert.equal(layout.align, 'center');
    assert.notDeepEqual(...layout.positions, 'The board must move between ends of its swing');
    for (const [left, top, right, bottom] of layout.positions) {
      assert.ok(left >= 0 && top >= 0 && right <= width && bottom <= height, JSON.stringify({width,height,layout}));
      if (width > 760) {
        const sageStartsAt = width * .57 + (height * .57 - top) * Math.tan(22 * Math.PI / 180);
        assert.ok(left >= sageStartsAt, 'The swinging board crosses into copper: ' + JSON.stringify({width,height,layout}));
      }
    }
    assert.ok(layout.footer <= height, JSON.stringify({width,height,layout}));
    const shot = await call('Page.captureScreenshot', {format:'png'}, design);
    await writeFile(join(root, '.test-captures', `copper-sage-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  const ringScales = await evaluate(design, `(() => {
    const screen = document.querySelector('.focusup-block-screen');
    const rings = screen.getAnimations({subtree:true}).find(animation => animation.animationName === 'focusup-rings-expand');
    rings.pause();
    return [0, 1500, 9000].map(time => {
      rings.currentTime = time;
      return new DOMMatrix(getComputedStyle(screen, '::before').transform).a;
    });
  })()`);
  assert.ok(ringScales[0] < .05 && ringScales[1] >= .89 && ringScales[1] <= .91 && ringScales[2] > 1, JSON.stringify(ringScales));
  await call('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]}, design);
  assert.equal(await evaluate(design, "getComputedStyle(document.querySelector('.focusup-block-timer')).animationName"), 'focusup-board-sway-gentle');
  assert.equal(await evaluate(design, "getComputedStyle(document.querySelector('.focusup-block-screen'), '::before').animationName"), 'focusup-rings-expand-gentle');
  console.log('PASS: Copper & Sage board animation, original palette, responsive layouts and reduced motion.');
  await call("Browser.close");
} finally {
  socket?.close();
  browser.kill();
}
