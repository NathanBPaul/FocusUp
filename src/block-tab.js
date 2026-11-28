const storageKey = "countdownTabs";
const duration = 10000;
let pending = Promise.resolve();
let retryTimer;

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

function retryReturn() {
  if (retryTimer) return;
  // Chrome can temporarily refuse tab edits while the new-tab button is held.
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    requestReturn();
  }, 100);
}

function requestReturn() {
  enqueue(returnToCountdown).catch(retryReturn);
}

async function returnToCountdown() {
  let locks = await readLocks();
  if (!locks.length) return;

  // Check the current window and tab state, not a possibly stale event snapshot.
  // Do not pull focus back from another app or across normal/incognito windows.
  const focused = await chrome.windows.getLastFocused();
  if (!focused.focused || !["normal", "popup"].includes(focused.type)) return;
  const candidates = locks
    .filter(lock => Boolean(lock.incognito) === Boolean(focused.incognito))
    .sort((a, b) => a.until - b.until || a.tabId - b.tabId);

  for (const lock of candidates) {
    let tab;
    try {
      tab = await chrome.tabs.get(lock.tabId);
    } catch {
      locks = locks.filter(item => item.tabId !== lock.tabId);
      await saveLocks(locks);
      continue;
    }
    if (lock.until <= Date.now()) continue;
    if (!tab.active) {
      await chrome.tabs.update(lock.tabId, { active: true });
    }
    if (lock.until > Date.now() && tab.windowId !== focused.id) {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    return;
  }
}

export function handleCountdownMessage(message, sender, respond) {
  if (message?.type !== "focusup-countdown") return false;
  if (sender.id !== chrome.runtime.id || sender.frameId > 0) return false;
  if (typeof message.token !== "string" || !message.token || !Number.isFinite(message.until)) return false;
  let source;
  try {
    source = new URL(sender.url || "about:blank");
  } catch {
    return false;
  }
  const blockedPage = chrome.runtime.getURL("blocked/blocked.html");
  const isBlockedPage = source.href.split(/[?#]/)[0] === blockedPage;
  const allowed = source.protocol === "https:" &&
    ["youtube.com", "www.youtube.com", "m.youtube.com", "instagram.com", "www.instagram.com"].includes(source.hostname);
  if (!allowed && !isBlockedPage) return false;

  enqueue(async () => {
    const tabId = sender.tab?.id ?? message.tabId;
    if (!Number.isInteger(tabId)) throw new Error("Missing countdown tab");
    const tab = await chrome.tabs.get(tabId);
    if (!sender.tab && (!isBlockedPage || tab.url?.split(/[?#]/)[0] !== blockedPage)) {
      throw new Error("Invalid countdown tab");
    }
    let locks = await readLocks();
    if (message.until > Date.now()) {
      const previous = locks.find(lock => lock.tabId === tabId && lock.token === message.token);
      locks = locks.filter(lock => lock.tabId !== tabId);
      locks.push({
        tabId,
        windowId: tab.windowId,
        incognito: Boolean(tab.incognito),
        token: message.token,
        origin: source.origin,
        until: Math.min(message.until, previous?.until ?? Infinity, Date.now() + duration),
      });
    } else {
      locks = locks.filter(lock => lock.tabId !== tabId || lock.token !== message.token);
    }
    await saveLocks(locks);
    // Recheck after saving: activation may have happened while storage was busy.
    requestReturn();
  }).then(() => respond({ ok: true }), () => respond({ ok: false }));
  return true;
}

// These events expose tab/window state without an extra browsing-history permission.
chrome.tabs.onActivated.addListener(requestReturn);
chrome.tabs.onCreated.addListener(tab => {
  if (tab.active) requestReturn();
});
chrome.windows.onFocusChanged.addListener(windowId => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) requestReturn();
});
chrome.tabs.onAttached.addListener(requestReturn);

function clearTab(tabId) {
  enqueue(async () => {
    await saveLocks((await readLocks()).filter(lock => lock.tabId !== tabId));
  }).then(requestReturn).catch(() => {});
}

chrome.tabs.onRemoved.addListener(clearTab);
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url) {
    enqueue(async () => {
      const locks = await readLocks();
      const origin = new URL(change.url).origin;
      await saveLocks(locks.filter(lock => lock.tabId !== tabId || lock.origin === origin));
    }).catch(() => {});
  }
  // Internal new-tab URLs can arrive after the initial activation event.
  if (tab?.active) requestReturn();
});

// Session storage survives service-worker suspension. Reconcile on every wake.
requestReturn();
