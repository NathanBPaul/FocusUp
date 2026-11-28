import { initSettingsPage } from "./ui.js";
initSettingsPage("youtube", (form) => {
  const config = { shorts: form.elements.shorts.value };
  for (const key of ["hideHome", "hideRelated", "hideComments", "hideSidebar", "allowSubscriptions", "allowVideos", "strictChannels"]) {
    config[key] = form.elements[key].checked;
  }
  for (const key of ["allowedChannels", "blockedChannels"]) {
    config[key] = form.elements[key].value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  }
  return config;
});
