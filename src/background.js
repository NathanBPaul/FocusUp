import { isProfileId } from "./core/profiles.js";
import { blockedPageUrl, buildDynamicRules, findBlockedDomain, normalizeDomain, MAX_DOMAINS } from "./core/rules.js";
import { getSettings } from "./storage/settings.js";
import { handleCountdownMessage } from "./block-tab.js";
import { replaceStudyStarterSites } from "./core/study-preset.js";
import "./core/study-video.js";
let pending = Promise.resolve();
function validationError(message) {
  const error = new Error(message);
  error.name = "FocusUpValidationError";
  return error;
}
function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch((error) => {
    if (error.name !== "FocusUpValidationError") console.error("FocusUp rule sync failed:", error);
  });
  return result;
}
export async function syncRules(settings) {
  const current = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: current.map((rule) => rule.id),
    addRules: buildDynamicRules(
      settings.blockedDomains[settings.activeProfileId],
      settings.activeProfileId,
      chrome.runtime.getURL(""),
    ),
  });
}

async function enforceVisibleWebsiteBlock(settings, expectedTabId) {
  const { activeProfileId, blockedDomains } = settings;
  const domains = blockedDomains[activeProfileId];
  if (!domains.length) return;

  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!Number.isInteger(tab?.id) || (expectedTabId !== undefined && expectedTabId !== tab.id)) return;
  // Wait for navigation to settle if the user is leaving this page.
  if (tab.pendingUrl && tab.pendingUrl !== tab.url) return;
  const domain = findBlockedDomain(tab.url, domains);
  if (domain) {
    await chrome.tabs.update(tab.id, {
      url: blockedPageUrl(chrome.runtime.getURL(""), activeProfileId, domain),
    });
  }
}

async function reconcileWebsiteBlocks() {
  const settings = await getSettings();
  await syncRules(settings);
  await enforceVisibleWebsiteBlock(settings);
}

function checkVisibleTab(tabId) {
  enqueue(async () => enforceVisibleWebsiteBlock(await getSettings(), tabId));
}

async function handleSettings(message) {
  const previous = await getSettings();
  const next = structuredClone(previous);
  // Input errors go back to the settings form; they are not worker failures.
  function validate(check) {
    try { return check(); } catch (error) {
      error.name = "FocusUpValidationError";
      throw error;
    }
  }
  function requireMode() {
    if (!isProfileId(message.profileId)) {
      throw validationError("Choose Focus Mode or Personal Mode.");
    }
  }
  if (message.action === "studyWebsites") {
    next.blockedDomains.study = validate(() => replaceStudyStarterSites(previous.blockedDomains.study, message.domains));
  } else if (message.action === "instagram") {
    requireMode();
    if (message.profileId === "study") throw validationError("Study Mode keeps Instagram messages available.");
    next.instagram[message.profileId] = validate(() => globalThis.FocusUpInstagram.normalize(message.config));
  } else if (message.action === "youtube") {
    requireMode();
    if (message.profileId === "study") throw validationError("Study Mode uses its own YouTube controls.");
    next.youtube[message.profileId] = validate(() => globalThis.FocusUpYouTube.normalize(message.config));
  } else if (message.action === "mode") {
    if (!isProfileId(message.profileId)) {
      throw validationError("Unknown mode.");
    }
    next.activeProfileId = message.profileId;
  } else if (["add", "remove"].includes(message.action)) {
    requireMode();
    const domain = validate(() => normalizeDomain(message.domain));
    const list = next.blockedDomains[message.profileId];
    if (message.action === "add") {
      if (list.includes(domain)) {
        throw validationError("This domain is already in this mode's list.");
      }
      if (list.length >= MAX_DOMAINS) {
        throw validationError(`Each mode supports up to ${MAX_DOMAINS} domains.`);
      }
      list.push(domain);
    } else {
      next.blockedDomains[message.profileId] = list.filter((item) => item !== domain);
    }
  } else if (message.action !== "get") {
    throw validationError("Unknown settings action.");
  }
  const updatesWebsiteRules = ["mode", "add", "remove", "studyWebsites"].includes(message.action);
  if (updatesWebsiteRules) await syncRules(next);
  try {
    if (message.action !== "get") {
      const platform = message.action === "youtube" || message.action === "instagram";
      await chrome.storage.local.set(platform ? { [message.action]: next[message.action] } : next);
    }
  } catch (error) {
    if (updatesWebsiteRules) await syncRules(previous);
    throw error;
  }
  return next;
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "focusup-countdown") {
    return handleCountdownMessage(message, sender, sendResponse);
  }
  if (message?.type === "focusup-study-remember") {
    if (sender.id !== chrome.runtime.id || !sender.url || !Number.isInteger(sender.tab?.id)) return;
    const source = new URL(sender.url);
    // The sender's document can predate a YouTube same-document navigation.
    const address = sender.frameId === 0 && sender.tab.url ? new URL(sender.tab.url) : source;
    if (source.protocol !== "https:" || !["youtube.com", "www.youtube.com", "m.youtube.com"].includes(source.hostname) ||
      address.origin !== source.origin || !globalThis.FocusUpStudyVideo.videoRoute(address.pathname) ||
      globalThis.FocusUpStudyVideo.videoId(address) !== message.videoId) return;
    enqueue(async () => {
      const stored = await chrome.storage.local.get(["activeProfileId", "studyApprovalsV1"]);
      if (stored.activeProfileId !== "study" || !globalThis.FocusUpStudyVideo.isVideoId(message.videoId)) return false;
      const previous = Array.isArray(stored.studyApprovalsV1) ? stored.studyApprovalsV1 : [];
      await chrome.storage.local.set({ studyApprovalsV1: [message.videoId, ...previous.filter(id =>
        id !== message.videoId && globalThis.FocusUpStudyVideo.isVideoId(id))].slice(0, 500) });
      return true;
    }).then(ok => sendResponse({ ok }), () => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type !== "focusup-settings" || sender.id !== chrome.runtime.id) {
    return;
  }
  enqueue(() => handleSettings(message)).then(
    (settings) => sendResponse({ ok: true, settings }),
    (error) => sendResponse({ ok: false, error: error.message }),
  );
  return true;
});
chrome.runtime.onInstalled.addListener(() => enqueue(reconcileWebsiteBlocks));
chrome.runtime.onStartup.addListener(() => enqueue(reconcileWebsiteBlocks));
chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    (changes.activeProfileId || changes.blockedDomains)
  ) {
    enqueue(reconcileWebsiteBlocks);
  }
});
// Restored pages and responses served by a site's worker can skip network rules.
chrome.tabs.onActivated.addListener(({ tabId }) => checkVisibleTab(tabId));
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (tab?.active && (change.url || change.status === "complete")) checkVisibleTab(tabId);
});
chrome.windows.onFocusChanged.addListener(windowId => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) checkVisibleTab();
});
enqueue(reconcileWebsiteBlocks);
