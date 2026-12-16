import { DEFAULT_PROFILE_ID, isProfileId } from "../core/profiles.js";
import { normalizeDomain, MAX_DOMAINS } from "../core/rules.js";
import { studyWebsites } from "../core/study-preset.js";
import "../core/youtube.js";
import "../core/instagram.js";
function readDomainList(values) {
  const domains = new Set();
  for (const value of Array.isArray(values) ? values : []) {
    try {
      domains.add(normalizeDomain(value));
    } catch {
      /* Ignore malformed stored entries. */
    }
  }
  return [...domains].slice(0, MAX_DOMAINS);
}
export async function getSettings() {
  const stored = await chrome.storage.local.get([
    "activeProfileId",
    "blockedDomains",
    "youtube",
    "instagram",
    "study",
  ]);
  const blockedDomains = {};
  for (const id of ["focus", "personal"]) {
    blockedDomains[id] = readDomainList(stored.blockedDomains?.[id]);
  }
  const youtube = {};
  for (const id of ["focus", "personal"]) {
    youtube[id] = globalThis.FocusUpYouTube.readStored(stored.youtube?.[id]);
  }
  const instagram = {};
  for (const id of ["focus", "personal"]) {
    try {
      const raw = stored.instagram?.[id];
      // Preserve existing restrictions when upgrading an older 11–20 Reel allowance.
      const migrated = Number.isInteger(raw?.reelLimit) && raw.reelLimit > 10 && raw.reelLimit <= 20
        ? { ...raw, reelLimit: 10 } : raw;
      instagram[id] = globalThis.FocusUpInstagram.normalize(migrated);
    } catch {
      instagram[id] = globalThis.FocusUpInstagram.defaults();
    }
  }
  const active = isProfileId(stored.activeProfileId) ? stored.activeProfileId : DEFAULT_PROFILE_ID;
  const hasStudyList = Array.isArray(stored.blockedDomains?.study);
  const legacyModes = active === "personal" ? ["personal", "focus"] : ["focus", "personal"];
  const legacyStudy = !hasStudyList && legacyModes.find(id => stored.study?.[id] === true);
  blockedDomains.study = hasStudyList ? readDomainList(stored.blockedDomains.study)
    : legacyStudy ? [...blockedDomains[legacyStudy]] : studyWebsites.map(site => site.domain);

  // Rebuild every supported setting group so older/simplified installs and partial
  // storage writes always give the popup and settings pages the shape they expect.
  const settings = {
    activeProfileId: legacyStudy === active ? "study" : active,
    blockedDomains,
    youtube,
    instagram,
  };
  if (legacyStudy) await chrome.storage.local.set(settings);
  return settings;
}
export async function getActiveProfileId() {
  return (await getSettings()).activeProfileId;
}
export async function requestSettings(action = "get", values = {}) {
  const response = await chrome.runtime.sendMessage({
    type: "focusup-settings",
    action,
    ...values,
  });
  if (!response?.ok) {
    throw new Error(response?.error || "Unable to update blocking rules.");
  }
  return response.settings;
}
