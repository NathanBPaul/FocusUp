import { spawn } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const root = process.cwd();
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let eventHandler = () => {};
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const profile = await mkdtemp(join(tmpdir(), "focusup-browser-"));
const browser = spawn(
  process.env.FOCUSUP_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    "--user-data-dir=" + profile,
    "--disable-extensions-except=" + root,
    "--load-extension=" + root,
    "about:blank",
  ],
  { windowsHide: true, stdio: "ignore" },
);
let ws;
try {
  let info;
  for (let i = 0; i < 80; i++) {
    try {
      const port = (await readFile(profile + "/DevToolsActivePort", "utf8")).split("\n")[0];
      info = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json();
      break;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(info, "Browser debugging endpoint unavailable");
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  let sequence = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (!msg.id) {
      eventHandler(msg);
    }
    if (msg.id) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    }
  };
  function call(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
      setTimeout(() => {
        if (pending.delete(id)) {
          reject(new Error("Timeout " + method));
        }
      }, 10000).unref();
    });
  }

  const {targetInfos} = await call("Target.getTargets");
  const target = targetInfos.find(t => t.type === "page");
  const {sessionId} = await call("Target.attachToTarget", {targetId: target.targetId, flatten:true});
  async function evaluate(expression) {
    const result=await call("Runtime.evaluate", {expression, awaitPromise:true, returnByValue:true}, sessionId);
    if(result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  await call("Page.navigate", {url:"file:///" + root.replaceAll("\\","/") + "/settings/youtube.html"},sessionId);
  await delay(500);
  const css=await readFile("src/adapters/youtube-scroll-guard.css","utf8");
  await evaluate('document.body.innerHTML = '+JSON.stringify('<ytd-guide-entry-renderer id="shorts"><a href="/shorts/">Shorts</a></ytd-guide-entry-renderer><ytd-mini-guide-entry-renderer id="mini"><a href="/shorts">Shorts</a></ytd-mini-guide-entry-renderer><ytd-guide-entry-renderer id="home"><a href="/">Home</a></ytd-guide-entry-renderer>')+'; const style=document.createElement("style");style.textContent='+JSON.stringify(css)+';document.head.append(style)');
  for(const active of [true,false]) {
    await evaluate('document.documentElement.classList.toggle("focusup-short-hide-entry",'+active+')');
    for(const id of ['shorts','mini']) assert.equal(await evaluate('getComputedStyle(document.getElementById('+JSON.stringify(id)+')).display') === 'none',active);
    assert.notEqual(await evaluate('getComputedStyle(document.getElementById("home")).display'),'none');
  }
  console.log("PASS: actual browser CSS hides expanded and compact Shorts rows and restores them, preserving Home.");
  await call("Browser.close");
} finally { ws?.close(); browser.kill(); }
