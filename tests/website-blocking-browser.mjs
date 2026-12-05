import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { MAX_DOMAINS } from "../src/core/rules.js";

export async function testWebsiteBlocking({ call, evaluate, settings, delay, extension, popup }) {
  const server = createServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { Location: url });
      response.end();
      return;
    }
    if (request.url === "/worker.js") {
      response.writeHead(200, { "Content-Type": "text/javascript" });
      response.end(`
        self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
        self.addEventListener('fetch', event => {
          if (event.request.mode === 'navigate') {
            event.respondWith(new Response('<title>From site worker</title><script>if (parent !== window) parent.postMessage("fixture frame loaded", "*")</script>', {
              headers: { 'Content-Type': 'text/html' },
            }));
          }
        });
      `);
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html", "Access-Control-Allow-Origin": "*" });
    response.end(request.url === "/embedded"
      ? '<title>Embedded website</title><script>parent.postMessage("fixture frame loaded", "*")</script>'
      : "<title>Website from network</title>");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = "127.0.0.1";
  const { port } = server.address();
  const url = `http://${host}:${port}/`;
  const otherOrigin = `http://localhost:${port}`;

  async function openWebsite(address = url) {
    const { targetId } = await call("Target.createTarget", { url: "about:blank" });
    await call("Target.activateTarget", { targetId });
    const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
    await call("Page.navigate", { url: address }, sessionId);
    return { targetId, sessionId };
  }

  async function waitForUrl(targetId, expected) {
    let actual;
    for (let attempt = 0; attempt < 50; attempt++) {
      const { targetInfos } = await call("Target.getTargets");
      actual = targetInfos.find(target => target.targetId === targetId)?.url;
      if (actual === expected) return;
      await delay(100);
    }
    assert.equal(actual, expected);
  }

  const blockedUrl = `${extension}/blocked/blocked.html?mode=personal&domain=${host}`;
  const close = tab => call("Target.closeTarget", { targetId: tab.targetId });
  const personal = () => settings("mode", { profileId: "personal" });
  const focus = () => settings("mode", { profileId: "focus" });

  async function visitHistory(tab, destination) {
    const { entries } = await call("Page.getNavigationHistory", {}, tab.sessionId);
    const entry = entries.find(item => item.url === destination);
    assert.ok(entry, `expected a history entry for ${destination}`);
    await call("Page.navigateToHistoryEntry", { entryId: entry.id }, tab.sessionId);
  }

  try {
    await settings("mode", { profileId: "focus" });
    const initial = await openWebsite();
    await waitForUrl(initial.targetId, url);
    await evaluate(initial.sessionId, `
      (async () => {
        await navigator.serviceWorker.register('/worker.js');
        await navigator.serviceWorker.ready;
      })()
    `);
    await close(initial);

    const controlled = await openWebsite();
    await waitForUrl(controlled.targetId, url);
    assert.equal(await evaluate(controlled.sessionId, "document.title"), "From site worker");
    await close(controlled);

    await settings("mode", { profileId: "personal" });
    await settings("add", { profileId: "personal", domain: host });
    const reopened = await openWebsite();
    await waitForUrl(reopened.targetId, blockedUrl);
    await close(reopened);

    await settings("mode", { profileId: "focus" });
    const openBeforeSwitch = await openWebsite();
    await waitForUrl(openBeforeSwitch.targetId, url);
    await settings("mode", { profileId: "personal" });
    await waitForUrl(openBeforeSwitch.targetId, blockedUrl);
    await close(openBeforeSwitch);

    await settings("remove", { profileId: "personal", domain: host });
    const openBeforeAdd = await openWebsite();
    await waitForUrl(openBeforeAdd.targetId, url);
    await settings("add", { profileId: "personal", domain: host });
    await waitForUrl(openBeforeAdd.targetId, blockedUrl);
    await close(openBeforeAdd);

    const reopenedAfterAdd = await openWebsite();
    await waitForUrl(reopenedAfterAdd.targetId, blockedUrl);
    await close(reopenedAfterAdd);

    const redirect = await openWebsite(otherOrigin + "/redirect");
    await waitForUrl(redirect.targetId, blockedUrl);
    await close(redirect);

    const unrelated = await openWebsite(otherOrigin + "/allowed");
    await waitForUrl(unrelated.targetId, otherOrigin + "/allowed");
    assert.equal(await evaluate(unrelated.sessionId, "document.title"), "Website from network");
    assert.match(await evaluate(unrelated.sessionId, `fetch(${JSON.stringify(url + "resource")}).then(response => response.text())`), /Website from network/);
    assert.equal(await evaluate(unrelated.sessionId, `new Promise(resolve => {
      const frame = document.createElement('iframe');
      const timeout = setTimeout(() => resolve(false), 3000);
      addEventListener('message', event => {
        if (event.source === frame.contentWindow && event.origin === ${JSON.stringify(new URL(url).origin)} && event.data === 'fixture frame loaded') {
          clearTimeout(timeout);
          resolve(true);
        }
      });
      frame.src = ${JSON.stringify(url + "embedded")};
      document.body.append(frame);
    })`), true, "the website block only applies to top-level navigation");
    await close(unrelated);

    await focus();
    const previouslyOpen = await openWebsite();
    await waitForUrl(previouslyOpen.targetId, url);
    const foreground = await openWebsite(otherOrigin + "/foreground");
    await waitForUrl(foreground.targetId, otherOrigin + "/foreground");
    await personal();
    await waitForUrl(previouslyOpen.targetId, url);
    await call("Target.activateTarget", { targetId: previouslyOpen.targetId });
    await waitForUrl(previouslyOpen.targetId, blockedUrl);
    await close(previouslyOpen);
    await close(foreground);

    await focus();
    const back = await openWebsite();
    await waitForUrl(back.targetId, url);
    const away = otherOrigin + "/history";
    await call("Page.navigate", { url: away }, back.sessionId);
    await waitForUrl(back.targetId, away);
    await personal();
    await visitHistory(back, url);
    await waitForUrl(back.targetId, blockedUrl);
    await close(back);

    await focus();
    const forward = await openWebsite(away);
    await waitForUrl(forward.targetId, away);
    await call("Page.navigate", { url }, forward.sessionId);
    await waitForUrl(forward.targetId, url);
    await visitHistory(forward, away);
    await waitForUrl(forward.targetId, away);
    await personal();
    await visitHistory(forward, url);
    await waitForUrl(forward.targetId, blockedUrl);
    await close(forward);

    await settings("remove", { profileId: "personal", domain: host });
    const afterRemove = await openWebsite();
    await waitForUrl(afterRemove.targetId, url);
    assert.equal(await evaluate(afterRemove.sessionId, "document.title"), "From site worker");
    await close(afterRemove);

    const almostFull = Array.from({ length: MAX_DOMAINS - 1 }, (_, index) => `fixture-${index}.example`);
    await evaluate(popup, `chrome.storage.local.set({ blockedDomains: { focus: [], personal: ${JSON.stringify(almostFull)} } })`);
    await settings("add", { profileId: "personal", domain: host });
    const browserRuleDomains = await evaluate(popup, `chrome.declarativeNetRequest.getDynamicRules().then(rules =>
      rules.sort((first, second) => first.id - second.id).map(rule => rule.condition.requestDomains[0]))`);
    assert.deepEqual(browserRuleDomains, [...almostFull, host]);
    const overflow = await evaluate(popup, `chrome.runtime.sendMessage({ type: 'focusup-settings', action: 'add', profileId: 'personal', domain: 'too-many.example' })`);
    assert.equal(overflow.ok, false);
    assert.equal(await evaluate(popup, "chrome.declarativeNetRequest.getDynamicRules().then(rules => rules.length)"), MAX_DOMAINS);
    const atCapacity = await openWebsite();
    await waitForUrl(atCapacity.targetId, blockedUrl);
    await close(atCapacity);
    await evaluate(popup, "chrome.storage.local.set({ blockedDomains: { focus: [], personal: [] } })");
    await settings("mode", { profileId: "focus" });
    console.log("PASS: website blocks on add, mode change, reopen, tab selection, redirects, and Back/Forward, including pages served by the site's service worker. Unrelated sites, embedded resources, and a removed domain stay available. Brave enforces the full 500-domain list and rejects overflow.");
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
