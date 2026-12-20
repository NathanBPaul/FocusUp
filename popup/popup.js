import { PROFILES } from "../src/core/profiles.js";
import { requestSettings } from "../src/storage/settings.js";
import { bindStudyOnline } from "../src/storage/study-online.js";

bindStudyOnline(document.querySelector("#study-online"));

const inputs = [...document.querySelectorAll('[name="mode"]')];
const status = document.querySelector("#status");
const domainInput = document.querySelector("#domain");
const list = document.querySelector("#domains");
const picker = document.querySelector(".mode-picker");
let settings;
let busy = false;

function controls() {
  picker.disabled = busy || !settings;
  domainInput.disabled = busy || !settings;
  document.querySelectorAll("button").forEach((button) => {
    button.disabled = busy || (!settings && button.id !== "retry");
  });
  document.body.dataset.state = busy ? "loading" : "ready";
}

function show() {
  const id = settings.activeProfileId;
  document.querySelector("#study-consent").hidden = id !== "study";
  const mode = `${PROFILES[id].name} Mode`;
  for (const input of inputs) input.checked = input.value === id;
  document.querySelector("#active-mode").textContent = `${mode} is active`;
  document.querySelector("#domain-count").textContent = settings.blockedDomains[id].length;
  list.setAttribute("aria-label", `Websites blocked in ${mode}`);
  list.replaceChildren();
  for (const domain of settings.blockedDomains[id]) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "domain-name";
    name.textContent = domain;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove";
    remove.setAttribute("aria-label", `Remove ${domain}`);
    remove.title = `Remove ${domain}`;
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>';
    remove.addEventListener("click", () => run("remove", { profileId: id, domain }));
    item.append(name, remove);
    list.append(item);
  }
  document.querySelector("#empty").hidden = settings.blockedDomains[id].length > 0;
  domainInput.removeAttribute("aria-invalid");
  status.dataset.state = "ready";
  status.textContent = "Changes apply immediately.";
}

async function run(action, values = {}) {
  if (busy) return;
  busy = true;
  controls();
  status.dataset.state = "loading";
  status.textContent = "Updating your settings…";
  try {
    settings = await requestSettings(action, values);
    show();
    if (action === "add" || action === "mode") domainInput.value = "";
  } catch (error) {
    if (settings) show();
    status.dataset.state = "error";
    const message = error.message || "";
    if (/already/.test(message)) {
      domainInput.setAttribute("aria-invalid", "true");
      status.textContent = "This website is already blocked in this mode.";
    } else if (/500|up to/.test(message)) {
      status.textContent = "You can block up to 500 websites per mode. Remove one and try again.";
    } else if (/domain/.test(message)) {
      domainInput.setAttribute("aria-invalid", "true");
      status.textContent = "Enter a website address, such as example.com, or paste a link.";
    } else {
      status.textContent = "Your settings couldn't be updated. Use the reload button to try again.";
    }
  } finally {
    busy = false;
    controls();
  }
}

inputs.forEach((input) => input.addEventListener("change", () => {
  if (input.checked) run("mode", { profileId: input.value });
}));
document.querySelector("#domain-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (settings && !busy) run("add", { profileId: settings.activeProfileId, domain: domainInput.value });
});
domainInput.addEventListener("input", () => domainInput.removeAttribute("aria-invalid"));
document.querySelector("#retry").addEventListener("click", () => run("get"));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && !busy && (changes.activeProfileId || changes.blockedDomains)) run("get");
});
run("get");
