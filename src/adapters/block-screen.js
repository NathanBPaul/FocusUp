(() => {
  const screens = new Map();
  const duration = 10000;
  const countdownToken = globalThis.crypto?.randomUUID?.();

  function syncCountdownTab() {
    if (!countdownToken || !globalThis.chrome?.runtime?.id) return;
    const until = Math.max(0, ...Array.from(screens.values(), screen => screen.until));
    const send = tabId => {
      chrome.runtime.sendMessage({ type: "focusup-countdown", token: countdownToken, until, tabId }).catch(() => {});
    };
    if (location.protocol === "chrome-extension:") {
      chrome.tabs.getCurrent(tab => { if (tab) send(tab.id); });
    } else {
      send();
    }
  }

  // Re-register immediately when a tab is hidden; background timers may be throttled.
  document.addEventListener("visibilitychange", syncCountdownTab);
  window.addEventListener("blur", syncCountdownTab);

  function updateGhost(ghost, value) {
    ghost.textContent = value;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return;
    const style = getComputedStyle(ghost);
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const metrics = context.measureText(value);
    const lineHeight = parseFloat(style.lineHeight);
    const { actualBoundingBoxAscent, actualBoundingBoxDescent, fontBoundingBoxAscent, fontBoundingBoxDescent } = metrics;
    if (![lineHeight, actualBoundingBoxAscent, actualBoundingBoxDescent, fontBoundingBoxAscent, fontBoundingBoxDescent].every(Number.isFinite)) return;
    const baseline = (lineHeight - fontBoundingBoxAscent - fontBoundingBoxDescent) / 2 + fontBoundingBoxAscent;
    ghost.style.setProperty("--focusup-ghost-offset", "0px");
    const top = ghost.getBoundingClientRect().top;
    const height = actualBoundingBoxAscent + actualBoundingBoxDescent;
    const inkBottom = top + baseline + actualBoundingBoxDescent;
    const offset = window.innerHeight + height / 4 + 5 - inkBottom;
    ghost.style.setProperty("--focusup-ghost-offset", `${offset}px`);
  }

  function remove(id) {
    const screen = screens.get(id);
    if (!screen) return;
    clearInterval(screen.timer);
    screen.element.remove();
    screens.delete(id);
    syncCountdownTab();
    document.documentElement.classList.toggle("focusup-block-active", screens.size > 0);
  }

  function show({ id, kicker, heading, accent, message, mode, redirectText, until, onFinish, messageId }) {
    let screen = screens.get(id);
    if (!screen) {
      const element = document.createElement("div");
      element.id = id;
      element.className = "focusup-block-screen";
      element.setAttribute("role", "dialog");
      element.setAttribute("aria-modal", "true");
      element.innerHTML = [
        '<header class="focusup-block-top"><div class="focusup-block-brand"><span class="focusup-block-leaf" aria-hidden="true"></span>FocusUp</div><span class="focusup-block-mode"></span></header>',
        '<main class="focusup-block-body"><div class="focusup-block-copy"><div class="focusup-block-kicker"></div><h1 class="focusup-block-heading"><span class="focusup-block-heading-main"></span><span class="focusup-block-heading-accent"></span></h1><p class="focusup-block-message"></p></div>',
        '<div class="focusup-block-timer"><span class="focusup-block-number" aria-hidden="true"></span><span class="focusup-block-seconds">SECONDS REMAINING</span></div></main>',
        '<footer class="focusup-block-footer"><span class="focusup-block-rule" aria-hidden="true"></span><span class="focusup-block-redirect" aria-live="polite"></span></footer>',
        '<div class="focusup-block-ghost-layer" aria-hidden="true"><span class="focusup-block-ghost"></span></div>'
      ].join("");
      document.documentElement.append(element);
      screen = { element, until: until || Date.now() + duration, onFinish, redirectText, timer: null, lastSecond: -1 };
      screens.set(id, screen);
      syncCountdownTab();
      document.documentElement.classList.add("focusup-block-active");
      screen.timer = setInterval(() => tick(id), 100);
    }
    screen.onFinish = onFinish;
    screen.redirectText = redirectText;
    screen.element.querySelector(".focusup-block-kicker").textContent = kicker;
    screen.element.querySelector(".focusup-block-heading-main").textContent = heading;
    screen.element.querySelector(".focusup-block-heading-accent").textContent = accent || "";
    screen.element.querySelector(".focusup-block-message").textContent = message;
    if (messageId) screen.element.querySelector(".focusup-block-message").id = messageId;
    screen.element.querySelector(".focusup-block-mode").textContent = mode === "personal" ? "Personal Mode" : "Focus Mode";
    tick(id);
    return screen.element;
  }

  function tick(id) {
    const screen = screens.get(id);
    if (!screen) return;
    const seconds = Math.max(0, Math.ceil((screen.until - Date.now()) / 1000));
    if (seconds !== screen.lastSecond) {
      screen.lastSecond = seconds;
      const value = String(seconds);
      screen.element.querySelector(".focusup-block-number").textContent = value;
      updateGhost(screen.element.querySelector(".focusup-block-ghost"), value);
      screen.element.querySelector(".focusup-block-redirect").textContent = screen.redirectText.replace("{seconds}", value);
      syncCountdownTab();
    }
    if (seconds === 0) {
      const finish = screen.onFinish;
      remove(id);
      finish?.();
    }
  }

  globalThis.FocusUpBlockScreen = Object.freeze({ show, remove });
})();
