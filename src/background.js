import { isProfileId } from "./core/profiles.js";
import { buildDynamicRules, normalizeDomain, MAX_DOMAINS } from "./core/rules.js";
import { getSettings } from "./storage/settings.js";
import { handleCountdownMessage } from "./block-tab.js";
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
  if (message.action === "instagram") {
    requireMode();
    next.instagram[message.profileId] = validate(() => globalThis.FocusUpInstagram.normalize(message.config));
  } else if (message.action === "youtube") {
    requireMode();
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
  const updatesWebsiteRules = ["mode", "add", "remove"].includes(message.action);
  if (updatesWebsiteRules) await syncRules(next);
  try {
    if (message.action !== "get") {
      await chrome.storage.local.set(next);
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
  if (message?.type !== "focusup-settings" || sender.id !== chrome.runtime.id) {
    return;
  }
  enqueue(() => handleSettings(message)).then(
    (settings) => sendResponse({ ok: true, settings }),
    (error) => sendResponse({ ok: false, error: error.message }),
  );
  return true;
});
chrome.runtime.onInstalled.addListener(() => enqueue(async () => syncRules(await getSettings())));
chrome.runtime.onStartup.addListener(() => enqueue(async () => syncRules(await getSettings())));
chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    (changes.activeProfileId || changes.blockedDomains)
  ) {
    enqueue(async () => syncRules(await getSettings()));
  }
});
enqueue(async () => syncRules(await getSettings()));
