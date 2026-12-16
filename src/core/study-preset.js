import { MAX_DOMAINS } from "./rules.js";

export const studyWebsites = Object.freeze([
  { label: "Reddit", domain: "reddit.com" },
  { label: "Poki", domain: "poki.com" },
  { label: "CrazyGames", domain: "crazygames.com" },
  { label: "Coolmath Games", domain: "coolmathgames.com" },
  { label: "Netflix", domain: "netflix.com" },
  { label: "Hotstar", domain: "hotstar.com" },
  { label: "JioHotstar", domain: "jiohotstar.com" },
  { label: "Prime Video", domain: "primevideo.com" },
  { label: "Disney+", domain: "disneyplus.com" },
  { label: "Unofficial movie site", domain: "streamimdb.ru" },
  { label: "Vegamovies", domain: "vegamovies.in" },
  { label: "Vegamovies", domain: "vegamovies.hot" },
]);

export function studyDomains(existing, selected) {
  const candidates = new Set(studyWebsites.map(site => site.domain));
  if (!Array.isArray(selected) || selected.some(domain => !candidates.has(domain))) {
    throw new Error("Choose websites from the Study preview.");
  }
  const domains = [...new Set([...existing, ...selected])];
  if (domains.length > MAX_DOMAINS) {
    throw new Error(`This mode can block up to ${MAX_DOMAINS} websites. Uncheck some websites and try again.`);
  }
  return domains;
}

export function replaceStudyStarterSites(existing, selected) {
  const starterSites = new Set(studyWebsites.map(site => site.domain));
  return studyDomains(existing.filter(domain => !starterSites.has(domain)), selected);
}
