import { initSettingsPage } from "./ui.js";
const form = document.querySelector("#config");
const approvedChannels = form.elements.allowedChannels;
const strictChannels = form.elements.strictChannels;
const approvalHint = document.querySelector("#approved-channels-required");

function syncApprovedChannelRequirement() {
  const hasValidChannel = approvedChannels.value.split(/\r?\n/).some((value) => {
    if (!value.trim()) return false;
    try {
      globalThis.FocusUpYouTube.channel(value);
      return true;
    } catch {
      return false;
    }
  });
  if (!hasValidChannel) strictChannels.checked = false;
  strictChannels.disabled = !hasValidChannel;
  approvalHint.hidden = hasValidChannel;
}

approvedChannels.addEventListener("input", syncApprovedChannelRequirement);
initSettingsPage("youtube", (form) => {
  const config = { shorts: form.elements.shorts.value };
  for (const key of ["hideHome", "hideRelated", "hideComments", "hideSidebar", "allowSubscriptions", "allowVideos", "strictChannels"]) {
    config[key] = form.elements[key].checked;
  }
  for (const key of ["allowedChannels", "blockedChannels"]) {
    config[key] = form.elements[key].value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  }
  return config;
}, syncApprovedChannelRequirement);
