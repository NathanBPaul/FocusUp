// Consent is local to this install. Existing Study users must also opt in.
export function bindStudyOnline(input) {
  const error = document.querySelector("#study-online-error");
  let revision = 0;
  async function sync() {
    const read = ++revision;
    input.disabled = true;
    try {
      const { studyOnline } = await chrome.storage.local.get("studyOnline");
      if (read !== revision) return;
      input.checked = studyOnline === true;
      input.disabled = false;
      error.hidden = true;
    } catch {
      error.hidden = false;
    }
  }
  input.addEventListener("change", async () => {
    input.disabled = true;
    try {
      await chrome.storage.local.set({ studyOnline: input.checked });
      await sync();
    } catch {
      await sync();
      error.hidden = false;
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.studyOnline) sync();
  });
  sync();
}
