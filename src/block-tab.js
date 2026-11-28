const storageKey = "countdownTabs";
let pending = Promise.resolve();

function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch(() => {});
  return result;
}

async function readLocks() {
  const stored = await chrome.storage.session.get(storageKey);
  return (stored[storageKey] || []).filter(lock => lock.until > Date.now());
}

async function saveLocks(locks) {
  await chrome.storage.session.set({ [storageKey]: locks });
}

export function handleCountdownMessage(message, sender, respond) {
  if (message?.type !== "focusup-countdown") return false;
  if (sender.id !== chrome.runtime.id || sender.frameId > 0) return false;
  const source = new URL(sender.url || "about:blank");
  const blockedPage = chrome.runtime.getURL("blocked/blocked.html");
  const allowed = ["youtube.com", "www.youtube.com", "m.youtube.com", "instagram.com", "www.instagram.com"].includes(source.hostname)
    || source.href.split("?")[0] === blockedPage;
  if (!allowed || typeof message.token !== "string") return false;

  enqueue(async () => {
    const tabId = sender.tab?.id ?? message.tabId;
    if (!Number.isInteger(tabId)) return;
    const tab = await chrome.tabs.get(tabId);
    if (!sender.tab && tab.url?.split("?")[0] !== blockedPage) return;
    let locks = await readLocks();
    if (message.until > Date.now()) {
      locks = locks.filter(lock => lock.tabId !== tabId);
      locks.push({ tabId, windowId: tab.windowId, token: message.token,
        origin: source.origin, until: Math.min(message.until, Date.now() + 10000) });
    } else {
      locks = locks.filter(lock => lock.tabId !== tabId || lock.token !== message.token);
    }
    await saveLocks(locks);
    if (message.until > Date.now() && tab.active === false) {
      returnToCountdown({ tabId: -1, windowId: tab.windowId });
    }
  }).then(() => respond({ ok: true }), () => respond({ ok: false }));
  return true;
}

// Tab activation needs no access to browsing history or additional permissions.
function returnToCountdown(info) {
  enqueue(async () => {
    const locks = await readLocks();
    const lock = locks.find(item => item.windowId === info.windowId);
    if (!lock || lock.tabId === info.tabId) return;
    try {
      await chrome.tabs.get(lock.tabId);
    } catch {
      await saveLocks(locks.filter(item => item.tabId !== lock.tabId));
      return;
    }
    try {
      await chrome.tabs.update(lock.tabId, { active: true });
    } catch {
      // Clicking a tab can briefly prevent Chrome from editing the tab strip.
      setTimeout(() => returnToCountdown(info), 100);
    }
  }).catch(() => {});
}

chrome.tabs?.onActivated?.addListener(returnToCountdown);

function clearTab(tabId) {
  enqueue(async () => saveLocks((await readLocks()).filter(lock => lock.tabId !== tabId))).catch(() => {});
}

chrome.tabs?.onRemoved?.addListener(clearTab);
chrome.tabs?.onUpdated?.addListener((tabId, change) => {
  if (!change.url) return;
  enqueue(async () => {
    const locks = await readLocks();
    const origin = new URL(change.url).origin;
    await saveLocks(locks.filter(lock => lock.tabId !== tabId || lock.origin === origin));
  }).catch(() => {});
});
