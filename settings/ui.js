import { requestSettings } from "../src/storage/settings.js";

export function initSettingsPage(platform, readConfig, afterShow = () => {}) {
  const form = document.querySelector("#config");
  const fieldset = form.querySelector("fieldset");
  const profile = document.querySelector("#profile");
  const status = document.querySelector("#status");
  const save = document.querySelector("#save");
  const reload = document.querySelector("#reload");
  const modes = [...document.querySelectorAll('[name="edit-mode"]')];
  const title = platform === "youtube" ? "YouTube" : "Instagram";
  const modeName = (id) => id === "focus" ? "Focus Mode" : "Personal Mode";
  let settings;
  let busy = false;

  function refreshOptions() {
    if (platform === "instagram") {
      const limited = form.elements.reels.value === "limit";
      document.querySelector("#reel-limit-row").hidden = !limited;
      const input = form.elements.reelLimit;
      input.disabled = busy || !settings || !limited;
      input.required = limited;
      document.querySelectorAll("[data-step]").forEach((button) => {
        button.disabled = busy || !settings || !limited ||
          (Number(button.dataset.step) < 0 ? Number(input.value) <= 1 : Number(input.value) >= 10);
      });
      document.querySelector("#reel-limit-help").textContent = {
        allow: "Browse Reels without a viewing limit.",
        limit: "Allow 1–10 distinct Reels. Leaving Reels or reloading starts a new visit.",
        block: "Reels stay blocked. Other Instagram pages remain available.",
      }[form.elements.reels.value];
    } else {
      document.querySelector("#short-note").textContent = {
        allow: "Watch Shorts without a viewing limit.",
        first: "Stop when you move to the next Short. Leaving Shorts or reloading resets the allowance.",
        block: "Shorts stay blocked. Regular videos follow your video access settings.",
      }[form.elements.shorts.value];
      const restricted = ["allowSubscriptions", "allowVideos"].filter((key) => !form.elements[key].checked).length;
      document.querySelector("#access-summary").textContent = restricted
        ? `${restricted} ${restricted === 1 ? "restriction" : "restrictions"} enabled`
        : "Subscriptions and playback allowed";
      const count = form.elements.blockedChannels.value.split(/\r?\n/).filter((value) => value.trim()).length;
      document.querySelector("#channel-summary").textContent = form.elements.strictChannels.checked
        ? "Only approved channels"
        : count ? `${count} ${count === 1 ? "channel" : "channels"} blocked` : "All channels allowed";
    }
  }
  function controls() {
    fieldset.disabled = busy || !settings;
    profile.disabled = busy || !settings;
    save.disabled = busy || !settings;
    reload.disabled = busy;
    save.textContent = busy && settings ? "Saving…" : "Save changes";
    for (const input of modes) {
      input.checked = input.value === profile.value;
      input.disabled = busy || !settings;
    }
    refreshOptions();
  }
  function explainMode() {
    document.querySelector("#active").textContent = settings.activeProfileId === profile.value
      ? `${modeName(profile.value)} is active. Your changes apply when saved.`
      : `${modeName(settings.activeProfileId)} is active. These settings apply when you switch to ${modeName(profile.value)}.`;
  }
  function show() {
    for (const [key, value] of Object.entries(settings[platform][profile.value])) {
      const input = form.elements[key];
      if (!input) continue;
      if (Array.isArray(value)) input.value = value.join("\n");
      else if (typeof value === "boolean") input.checked = value;
      else input.value = value;
    }
    explainMode();
    controls();
    afterShow(form, settings, profile.value);
    status.dataset.state = "ready";
  }
  async function load(initial = false) {
    if (busy) return;
    busy = true;
    controls();
    try {
      settings = await requestSettings();
      if (initial) profile.value = settings.activeProfileId;
      show();
      status.textContent = `${modeName(profile.value)} settings loaded.`;
    } catch {
      status.dataset.state = "error";
      status.textContent = "Your settings couldn't be loaded. Choose Restore saved to try again.";
    } finally {
      busy = false;
      controls();
    }
  }
  for (const input of modes) {
    input.addEventListener("change", () => {
      if (!input.checked || busy || !settings) return;
      profile.value = input.value;
      profile.dispatchEvent(new Event("change"));
    });
  }
  profile.addEventListener("change", () => {
    if (busy || !settings) return;
    show();
    status.textContent = `${modeName(profile.value)} settings loaded.`;
  });
  form.addEventListener("input", () => {
    if (busy || !settings) return;
    refreshOptions();
    const dirty = JSON.stringify(readConfig(form)) !== JSON.stringify(settings[platform][profile.value]);
    status.dataset.state = dirty ? "dirty" : "ready";
    status.textContent = dirty ? "Changes not saved." : `${modeName(profile.value)} settings loaded.`;
  });
  document.querySelectorAll("[data-step]").forEach((button) => {
    button.addEventListener("click", () => {
      if (busy || !settings) return;
      form.elements.reelLimit.stepUp(Number(button.dataset.step));
      form.elements.reelLimit.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy || !settings) return;
    const config = readConfig(form);
    busy = true;
    status.textContent = "Saving your changes…";
    controls();
    try {
      settings = await requestSettings(platform, { profileId: profile.value, config });
      show();
      status.textContent = `Your ${title} settings have been saved.`;
    } catch (error) {
      status.dataset.state = "error";
      const message = error.message || "";
      if (platform === "youtube" && /channel|@handle|display name/i.test(message)) {
        document.querySelector("#channel-rules").open = true;
        status.textContent = message;
      } else if (/Reel limit/.test(message)) status.textContent = message;
      else status.textContent = "Your changes couldn't be saved. Please try again.";
    } finally {
      busy = false;
      controls();
    }
  });
  reload.addEventListener("click", () => load());
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.activeProfileId && settings) {
      settings.activeProfileId = changes.activeProfileId.newValue === "focus" ? "focus" : "personal";
      explainMode();
    }
  });
  load(true);
}
