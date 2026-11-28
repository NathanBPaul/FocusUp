import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const root = process.cwd();
const browserPath = process.env.FOCUSUP_BROWSER || "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe";
const profile = join(root, ".test-captures", "design-browser");
await mkdir(profile, { recursive: true });
const child = spawn(browserPath, [
  "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"
], { windowsHide: true, stdio: "ignore" });
let socket;
try {
  let info;
  for (let i = 0; i < 80; i++) {
    try {
      const port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0];
      info = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json();
      break;
    } catch { await new Promise(resolve => setTimeout(resolve, 200)); }
  }
  if (!info) throw new Error("Browser did not start");
  socket = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    const task = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) task.reject(new Error(JSON.stringify(message.error)));
    else task.resolve(message.result);
  };
  function call(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      setTimeout(() => { if (pending.delete(id)) reject(new Error("Timed out: " + method)); }, 12000).unref();
    });
  }
  const { targetId } = await call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
  await call("Page.enable", {}, sessionId);
  const base = pathToFileURL(join(root, "designs", "blocking-concepts.html")).href;
  const concepts = [
    ["1", "01-forest-lantern.png", 1440, 900],
    ["2", "02-editorial-ink.png", 1440, 900],
    ["3", "03-copper-sage.png", 1440, 900],
    ["4", "04-midnight-grove.png", 1440, 900],
    ["5", "05-moss-paper.png", 1440, 900],
    ["gallery", "00-all-concepts.png", 1700, 1940],
  ];
  for (const [view, filename, width, height] of concepts) {
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
    await call("Page.navigate", { url: base + "?view=" + view }, sessionId);
    for (let attempt = 0; attempt < 40; attempt++) {
      const result = await call("Runtime.evaluate", {
        expression: "document.readyState === 'complete' && document.documentElement.dataset.view === " + JSON.stringify(view),
        returnByValue: true,
      }, sessionId);
      if (result.result.value) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    await new Promise(resolve => setTimeout(resolve, 250));
    const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }, sessionId);
    await writeFile(join(root, "designs", filename), Buffer.from(data, "base64"));
    console.log(filename);
  }
  await call("Browser.close");
} finally {
  socket?.close();
  child.kill();
}