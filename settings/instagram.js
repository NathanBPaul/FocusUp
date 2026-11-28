import { initSettingsPage } from "./ui.js";
initSettingsPage("instagram", (form) => ({
  reels: form.elements.reels.value,
  reelLimit: Number(form.elements.reelLimit.value),
  blockExplore: form.elements.blockExplore.checked,
  hideFeed: form.elements.hideFeed.checked,
}));
