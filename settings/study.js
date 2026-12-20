import { studyWebsites } from "../src/core/study-preset.js";
import { modeName } from "../src/core/profiles.js";
import { findBlockedDomain, MAX_DOMAINS, normalizeDomain } from "../src/core/rules.js";
import { requestSettings } from "../src/storage/settings.js";
import { bindStudyOnline } from "../src/storage/study-online.js";

bindStudyOnline(document.querySelector("#study-online"));

const form = document.querySelector("#study-form");
const options = document.querySelector("#study-options");
const status = document.querySelector("#study-status");
const apply = document.querySelector("#study-apply");
const domainForm = document.querySelector("#study-domain-form");
const domainInput = document.querySelector("#study-domain");
const domainStatus = document.querySelector("#study-domain-status");
const customOptions = document.querySelector("#study-custom-options");
const customSites = document.querySelector("#study-custom-sites");
const customList = document.querySelector("#study-custom-domains");
const starterDomains = new Set(studyWebsites.map(({ domain }) => domain));
let settings;
let busy = false;
let refreshPending = false;
let refreshVersion = 0;

const starterList = document.querySelector("#study-domains");
const starterInputs = studyWebsites.map(({ label, domain }) => {
  const row = document.createElement("label");
  row.className = "setting-row";
  const text = document.createElement("span");
  text.textContent = `${label} (${domain})`;
  const input = document.createElement("input");
  Object.assign(input, { type: "checkbox", name: "domain", value: domain });
  row.append(text, input);
  starterList.append(row);
  return input;
});

function controls() {
  const disabled = !settings || busy;
  options.disabled = apply.disabled = customOptions.disabled = disabled;
  for (const button of customList.querySelectorAll("button")) button.disabled = disabled;
}

function render(next, preserveStarterEdits = true) {
  const domains = next.blockedDomains.study;
  const previousDomains = settings?.blockedDomains.study;
  settings = next;
  document.querySelector("#study-mode").textContent = `${modeName(settings.activeProfileId)} is active. Choose a mode in the FocusUp popup.`;

  const access = document.querySelector("#study-access");
  const details = [];
  if (findBlockedDomain("https://www.youtube.com/", domains)) details.push("The website block for YouTube takes priority.");
  if (findBlockedDomain("https://www.instagram.com/", domains)) details.push("The website block for Instagram takes priority.");
  access.hidden = !details.length;
  access.textContent = details.join(" ");

  for (const input of starterInputs) {
    const edited = previousDomains && input.checked !== previousDomains.includes(input.value);
    if (!preserveStarterEdits || !edited) input.checked = domains.includes(input.value);
  }

  const customDomains = domains.filter(domain => !starterDomains.has(domain));
  const previousCustomDomains = previousDomains?.filter(domain => !starterDomains.has(domain));
  if (customDomains.join(",") !== previousCustomDomains?.join(",")) {
    customList.replaceChildren(...customDomains.map(domain => {
      const item = document.createElement("li");
      item.className = "setting-row";
      const name = document.createElement("span");
      name.textContent = domain;
      const remove = document.createElement("button");
      Object.assign(remove, { type: "button", className: "button-secondary", textContent: "Remove" });
      remove.setAttribute("aria-label", `Remove ${domain}`);
      remove.addEventListener("click", async () => {
        const index = [...customList.children].indexOf(item);
        const saved = await update("remove", { domain });
        (saved ? customList.children[index]?.querySelector("button") ?? domainInput : remove).focus();
      });
      item.append(name, remove);
      return item;
    }));
    customSites.hidden = !customDomains.length;
  }
  controls();
}

async function refresh() {
  if (busy) {
    refreshPending = true;
    return;
  }
  const current = settings;
  const version = ++refreshVersion;
  try {
    const next = await requestSettings();
    if (!busy && current === settings && version === refreshVersion) render(next);
  } catch {
    if (!settings) domainStatus.textContent = "Your settings couldn't be loaded. Reload this page to try again.";
  }
}

async function update(action, values) {
  if (!settings || busy) return false;
  const savingSuggestions = action === "studyWebsites";
  const feedback = savingSuggestions ? status : domainStatus;
  busy = true;
  controls();
  feedback.textContent = "Updating your settings…";
  try {
    render(await requestSettings(action, { ...values, profileId: "study" }), !savingSuggestions);
    if (savingSuggestions) feedback.textContent = "Study Mode website blocks saved.";
    else feedback.textContent = action === "add" ? `${values.domain} blocked in Study Mode.` : `${values.domain} removed from Study Mode.`;
    return true;
  } catch (error) {
    if (action === "add" && /already/.test(error.message)) {
      domainInput.setAttribute("aria-invalid", "true");
      feedback.textContent = "This website is already blocked in Study Mode.";
    } else if (/up to/.test(error.message)) {
      feedback.textContent = `You can block up to ${MAX_DOMAINS} websites. Remove one and try again.`;
    } else {
      feedback.textContent = "Website blocks couldn't be updated. Please try again.";
    }
    return false;
  } finally {
    busy = false;
    controls();
    if (refreshPending) {
      refreshPending = false;
      refresh();
    }
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  update("studyWebsites", { domains: new FormData(form).getAll("domain") });
});

domainForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!settings || busy) return;
  let domain;
  try {
    domain = normalizeDomain(domainInput.value);
  } catch {
    domainInput.setAttribute("aria-invalid", "true");
    domainStatus.textContent = "Enter a website address, such as example.com, or paste a link.";
    domainInput.focus();
    return;
  }
  domainInput.removeAttribute("aria-invalid");
  if (await update("add", { domain })) domainInput.value = "";
  domainInput.focus();
});

domainInput.addEventListener("input", () => domainInput.removeAttribute("aria-invalid"));
chrome.storage.onChanged.addListener((changes, area) => {
  if (settings && area === "local" && (changes.activeProfileId || changes.blockedDomains)) refresh();
});
await refresh();
if (settings) domainStatus.textContent = "Website blocks added here are saved immediately.";
