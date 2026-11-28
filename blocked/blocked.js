import { isProfileId } from "../src/core/profiles.js";
const params = new URLSearchParams(location.search);
const mode = isProfileId(params.get("mode")) ? params.get("mode") : "focus";
const domain = params.get("domain") || "This website";
function goToStart() {
  if (!chrome.tabs?.getCurrent) { location.replace("about:blank"); return; }
  chrome.tabs.getCurrent((tab) => {
    if (!tab?.id || chrome.runtime.lastError) { location.replace("about:blank"); return; }
    chrome.tabs.update(tab.id, { url: "chrome://newtab/" }, () => {
      if (chrome.runtime.lastError) location.replace("about:blank");
    });
  });
}
FocusUpBlockScreen.show({
  id: "focusup-site-gate",
  kicker: "WEBSITE BLOCKED / " + domain,
  heading: "Not today,",
  accent: domain + ".",
  message: "Your friendly neighbourhood FocusUp has parked this detour while " + (mode === "focus" ? "Focus Mode" : "Personal Mode") + " is on. What you came here for is still waiting.",
  mode,
  messageId: "reason",
  redirectText: "Heading back to the start in {seconds} seconds",
  onFinish: goToStart,
});
