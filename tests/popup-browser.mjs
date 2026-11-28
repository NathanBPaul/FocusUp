import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function testPopup({ call, evaluate, settings, delay, popup, extension }) {
  async function waitFor(expression, expected) {
    for (let i = 0; i < 50; i++) {
      if ((await evaluate(popup, expression)) === expected) return;
      await delay(100);
    }
    assert.equal(await evaluate(popup, expression), expected, expression);
  }
  async function ready() {
    await waitFor("document.querySelector('#status').dataset.state", "ready");
  }
  async function add(domain, count) {
    await evaluate(popup, `document.querySelector('#domain').value=${JSON.stringify(domain)};document.querySelector('#domain-form').requestSubmit()`);
    await ready();
    await waitFor("document.querySelector('#domain-count').textContent", String(count));
  }
  async function capture(name) {
    if (!process.env.FOCUSUP_CAPTURE_DIR) return;
    await mkdir(process.env.FOCUSUP_CAPTURE_DIR, { recursive: true });
    const height = await evaluate(popup, "Math.ceil(document.body.getBoundingClientRect().height)");
    const screenshot = await call("Page.captureScreenshot", {
      format: "png", clip: { x: 0, y: 0, width: 380, height, scale: 1 }, captureBeyondViewport: true,
    }, popup);
    await writeFile(join(process.env.FOCUSUP_CAPTURE_DIR, name + ".png"), Buffer.from(screenshot.data, "base64"));
  }
  const baseline = await settings("get");
  await call("Emulation.setDeviceMetricsOverride", { width: 380, height: 600, deviceScaleFactor: 1, mobile: false }, popup);
  await ready();
  await evaluate(popup, "document.querySelector('[name=mode][value=focus]').click()");
  await waitFor("document.querySelector('#active-mode').textContent", "Focus Mode is active");
  await add("https://REDDIT.com/r/study", 1);
  await add("x.com", 2);
  await add("netflix.com", 3);
  assert.deepEqual((await settings("get")).blockedDomains.focus, ["reddit.com", "x.com", "netflix.com"]);
  assert.equal(await evaluate(popup, "document.documentElement.scrollWidth <= 380"), true);
  assert.ok(await evaluate(popup, "document.body.getBoundingClientRect().height <= 600"), "Popup exceeds browser height");
  await capture("popup-focus");
  await evaluate(popup, "document.querySelector('[aria-label=\"Remove x.com\"]').click()");
  await waitFor("document.querySelector('#domain-count').textContent", "2");
  await evaluate(popup, "document.querySelector('#domain').value='reddit.com';document.querySelector('#domain-form').requestSubmit()");
  // A duplicate is rejected rather than becoming a second list entry.
  await waitFor("document.querySelector('#status').dataset.state", "error");
  assert.equal((await settings("get")).blockedDomains.focus.length, 2);
  await evaluate(popup, "document.querySelector('#domain').value='bad domain';document.querySelector('#domain-form').requestSubmit()");
  await waitFor("document.querySelector('#status').textContent.includes('Enter a website address')", true);
  await waitFor("document.querySelector('#domain').getAttribute('aria-invalid')", "true");
  await evaluate(popup, "document.querySelector('[name=mode][value=personal]').click()");
  await waitFor("document.querySelector('#active-mode').textContent", "Personal Mode is active");
  await waitFor("document.querySelector('#domain-count').textContent", "0");
  assert.equal(await evaluate(popup, "document.querySelector('#empty').hidden"), false);
  await capture("popup-personal");
  await add("work.example.org", 1);
  await evaluate(popup, "document.querySelector('[name=mode][value=focus]').click()");
  await waitFor("document.querySelector('#domain-count').textContent", "2");
  await call("Page.reload", {}, popup);
  await ready();
  assert.equal(await evaluate(popup, "document.querySelector('#domain-count').textContent"), "2");
  assert.equal((await settings("get")).blockedDomains.personal[0], "work.example.org");
  const domains = Array.from({ length: 25 }, (_, i) => `site${i}.example.com`);
  await evaluate(popup, `chrome.storage.local.set({blockedDomains:{focus:${JSON.stringify(domains)},personal:['work.example.org']}})`);
  await waitFor("document.querySelector('#domain-count').textContent", "25");
  assert.equal(await evaluate(popup, "document.querySelector('#domains').scrollHeight > document.querySelector('#domains').clientHeight"), true);
  assert.ok(await evaluate(popup, "document.querySelector('footer').getBoundingClientRect().bottom <= 600"));
  for (const platform of ["youtube", "instagram"]) {
    const before = (await call("Target.getTargets")).targetInfos.map((target) => target.targetId);
    await evaluate(popup, `document.querySelector('a[href="../settings/${platform}.html"]').click()`);
    let opened;
    for (let i = 0; i < 50; i++) {
      opened = (await call("Target.getTargets")).targetInfos.find((target) => !before.includes(target.targetId) && target.url === extension + `/settings/${platform}.html`);
      if (opened) break;
      await delay(100);
    }
    assert.ok(opened, `${platform} settings link did not open`);
    await call("Target.closeTarget", { targetId: opened.targetId });
  }
  await evaluate(popup, `chrome.storage.local.set(${JSON.stringify({activeProfileId:baseline.activeProfileId,blockedDomains:baseline.blockedDomains})})`);
  await settings("get");
  await ready();
  console.log("PASS: Sage & Paper popup mode switching, add/remove, validation, counts, empty state, reload persistence, long-list scrolling, height, and both settings links.");
}
