import { studyText } from "./core/study-text.js";
import { studyEndpoint } from "./study-endpoint.js";
import "./core/study-video.js";

const video = globalThis.FocusUpStudyVideo;
const pending = new Map();

function validSender(sender, id) {
  if (sender.id !== chrome.runtime.id || !Number.isInteger(sender.tab?.id) || !video.isVideoId(id)) return false;
  try {
    const source = new URL(sender.url);
    const address = sender.frameId === 0 && sender.tab.url ? new URL(sender.tab.url) : source;
    return ["https://youtube.com", "https://www.youtube.com", "https://m.youtube.com"].includes(source.origin) &&
      address.origin === source.origin && video.videoId(address) === id;
  } catch {
    return false;
  }
}

async function requestDecision(body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(studyEndpoint, {
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
      cache: "no-store", headers: { "Content-Type": "application/json" }, body, signal: controller.signal,
    });
    if (!response.ok) return "unavailable";
    const { decision } = await response.json();
    return ["allow", "block", "uncertain"].includes(decision) ? decision : "unavailable";
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkStudy(message, sender) {
  if (!validSender(sender, message.videoId)) return "unavailable";
  const text = studyText(message);
  if (!text) return "unavailable";
  const stored = await chrome.storage.local.get(["activeProfileId", "studyOnline"]);
  if (stored.activeProfileId !== "study") return "unavailable";
  if (!studyEndpoint.startsWith("https://")) return "unconfigured";
  if (stored.studyOnline !== true) return "consent";
  const body = JSON.stringify(text);
  if (!pending.has(body)) {
    pending.set(body, requestDecision(body).finally(() => pending.delete(body)));
  }
  return pending.get(body);
}
