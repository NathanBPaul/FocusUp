(() => {
  const screens = new Map();
  const duration = 10000;
  const countdownToken = globalThis.crypto?.randomUUID?.();
  let numberMetrics;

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

  function updateNumber(number, seconds) {
    const value = String(seconds);
    number.textContent = value;
    number.setAttribute("aria-label", seconds === 1 ? "1 second remaining" : `${value} seconds remaining`);

    if (numberMetrics === undefined) {
      numberMetrics = document.createElement("canvas").getContext("2d");
    }
    if (!numberMetrics) return;
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(number);
    numberMetrics.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    const { actualBoundingBoxAscent, actualBoundingBoxDescent, fontBoundingBoxAscent, fontBoundingBoxDescent } =
      numberMetrics.measureText(value);

    // Align the center of the visible numeral with the center of its line box.
    const offset = (actualBoundingBoxAscent - actualBoundingBoxDescent - fontBoundingBoxAscent + fontBoundingBoxDescent) / 2;
    if (Number.isFinite(offset)) {
      number.style.setProperty("--focusup-number-offset", `${offset / parseFloat(fontSize)}em`);
    }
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

  function show({ id, kicker, heading, accent, message, mode, until, onFinish, messageId }) {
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
        '<div class="focusup-block-hanger"><div class="focusup-block-timer"><span class="focusup-block-timer-label">Heading back in</span><span class="focusup-block-number" role="timer" aria-live="off" aria-label="10 seconds remaining"></span><div class="focusup-block-track" aria-hidden="true"><span class="focusup-block-progress"></span></div></div><span class="focusup-block-nail" aria-hidden="true"></span></div></main>',
        '<footer class="focusup-block-footer">Let’s go back to what matters.</footer>'
      ].join("");
      const startedAt = Date.now();
      const deadline = until ?? startedAt + duration;
      const elapsed = Math.max(0, duration - (deadline - startedAt));
      element.style.setProperty("--focusup-rings-delay", `${-elapsed}ms`);
      document.documentElement.append(element);
      screen = { element, until: deadline, onFinish, timer: null, lastSecond: -1 };
      screens.set(id, screen);
      syncCountdownTab();
      document.documentElement.classList.add("focusup-block-active");
      screen.timer = setInterval(() => tick(id), 100);
    }
    screen.onFinish = onFinish;
    screen.element.querySelector(".focusup-block-kicker").textContent = kicker;
    screen.element.querySelector(".focusup-block-heading-main").textContent = heading;
    screen.element.querySelector(".focusup-block-heading-accent").textContent = accent || "";
    screen.element.querySelector(".focusup-block-message").textContent = message;
    if (messageId) screen.element.querySelector(".focusup-block-message").id = messageId;
    screen.element.querySelector(".focusup-block-mode").textContent = { focus: "Focus Mode", personal: "Personal Mode", study: "Study Mode" }[mode] || "Focus Mode";
    tick(id);
    return screen.element;
  }

  function tick(id) {
    const screen = screens.get(id);
    if (!screen) return;
    const remaining = Math.max(0, screen.until - Date.now());
    const seconds = Math.ceil(remaining / 1000);
    screen.element.querySelector(".focusup-block-progress").style.setProperty("--focusup-progress", Math.min(1, remaining / duration));
    if (seconds !== screen.lastSecond) {
      screen.lastSecond = seconds;
      updateNumber(screen.element.querySelector(".focusup-block-number"), seconds);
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
