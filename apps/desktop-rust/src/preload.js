function initAnicode(origin, theme, test, platform, frameStyle) {
  if (window.top !== window || location.origin !== origin) return;
  const pending = new Map();
  let sequence = 0;
  function request(action, args) {
    const id = ++sequence;
    const payload = JSON.stringify({ action, id, ...args });
    if (new TextEncoder().encode(payload).length > 32768)
      return Promise.reject(new Error("Request too large"));
    return new Promise((resolve) => {
      pending.set(id, resolve);
      window.ipc.postMessage(payload);
    });
  }
  window.addEventListener("anicode-reply", ({ detail: [id, result] }) => {
    const resolve = pending.get(id);
    pending.delete(id);
    resolve?.(result);
  });
  let activationListener;
  let pendingWorkspace;
  let workspaceTaken = false;
  let allowActivation = !test;
  async function activate() {
    if (!activationListener || !allowActivation || workspaceTaken) return;
    pendingWorkspace ??= request("TakeWorkspace", {});
    const workspaceRoot = await pendingWorkspace;
    if (!activationListener || !workspaceRoot || workspaceTaken) return;
    workspaceTaken = true;
    activationListener({
      version: 1,
      platform,
      type: "open-workspace",
      requestId: crypto.randomUUID(),
      workspaceRoot,
    });
  }
  Object.defineProperty(window, "anicode", {
    value: Object.freeze({
      revealWindow: async () => window.ipc.postMessage("reveal"),
      appActivation: Object.freeze({
        onRequest(listener) {
          activationListener = listener;
          return () => {
            if (activationListener === listener) activationListener = undefined;
          };
        },
        setReady: async (ready) => {
          if (ready) await activate();
        },
        complete: async (result) => {
          if (!result.ok) {
            if (test) window.ipc.postMessage("test:project-error");
            else window.alert(result.message);
          }
        },
      }),
      pickFolder: (options) => request("PickFolder", { initial: options?.initialPath ?? null }),
      openExternal: async (url) => {
        if (!(await request("OpenExternal", { url }))) throw new Error("Could not open this link.");
      },
    }),
  });
  try {
    const key = "t3code:themes:v1";
    const themes = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(themes)) {
      // A user-edited copy keeps its own palette.
      if (!themes.some((t) => t?.id === theme.id)) themes.push(theme);
      const serialized = JSON.stringify(themes);
      if (localStorage.getItem(key) !== serialized) localStorage.setItem(key, serialized);
      if (!localStorage.getItem("t3code:theme")) {
        localStorage.setItem("t3code:theme", theme.id);
        localStorage.setItem("t3code:theme-appearance-mode", "dark");
      }
    }
  } catch {
    // Keep an unreadable library intact. T3 can still start in its standard appearance.
  }
  window.addEventListener("keydown", (event) => {
    if (!event.isTrusted || event.isComposing || event.altKey) return;
    const command =
      event.key === "F11"
        ? "fullscreen"
        : event.ctrlKey && !event.shiftKey
          ? {
              Equal: "larger",
              Minus: "smaller",
              Digit0: "reset",
              KeyR: "reload",
            }[event.code]
          : undefined;
    if (!command || event.defaultPrevented) return;
    event.preventDefault();
    if (!event.repeat || command === "larger" || command === "smaller")
      window.ipc.postMessage(command);
  });
  window.addEventListener(
    "DOMContentLoaded",
    () => {
      const root = document.documentElement;
      root.dataset.anicodeFrame = "normal";
      const style = document.createElement("style");
      style.textContent = frameStyle;
      document.head.append(style);
      const buttons = document.createElement("div");
      buttons.id = "anicode-caption";
      buttons.setAttribute("role", "group");
      buttons.setAttribute("aria-label", "Window controls");
      function captionButton(command, label, path) {
        const button = document.createElement("button");
        button.type = "button";
        button.title = label;
        button.setAttribute("aria-label", label);
        button.innerHTML = `<svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor"><path d="${path}"/></svg>`;
        button.addEventListener("click", () => window.ipc.postMessage(command));
        buttons.append(button);
        return button;
      }
      const maximizePath = "M1.5 1.5h9v9h-9z";
      captionButton("minimize", "Minimize", "M1 6.5h10");
      const maximize = captionButton("maximize", "Maximize", maximizePath);
      captionButton("close", "Close", "m1 1 10 10M1 11 11 1");
      const edges = document.createElement("div");
      edges.id = "anicode-resize";
      for (const direction of ["n", "ne", "e", "se", "s", "sw", "w", "nw"]) {
        const edge = document.createElement("div");
        edge.dataset.edge = direction;
        edge.style.cursor = direction + "-resize";
        edge.addEventListener("mousedown", (event) => {
          if (event.button !== 0 || !event.isTrusted) return;
          event.preventDefault();
          window.ipc.postMessage("resize-" + direction);
        });
        edges.append(edge);
      }
      // Outside the app root so dialogs can make the workspace inert without disabling the caption.
      root.append(buttons, edges);
      window.addEventListener("anicode-frame", ({ detail: { maximized, fullscreen } }) => {
        root.dataset.anicodeFrame = fullscreen ? "fullscreen" : maximized ? "maximized" : "normal";
        maximize.title = maximized ? "Restore" : "Maximize";
        maximize.setAttribute("aria-label", maximize.title);
        maximize
          .querySelector("path")
          .setAttribute("d", maximized ? "M1.5 3.5h7v7h-7zM3.5 3V1.5h7v7H9" : maximizePath);
      });
      window.ipc.postMessage("ready");
      const interactive =
        'button,a,input,textarea,select,summary,[contenteditable],[draggable="true"],[role="button"],[role="tab"],[role="menuitem"],[role="separator"],[data-edge],[data-slot="dialog-popup"]';
      let press;
      window.addEventListener("mousedown", (event) => {
        press = null;
        if (
          !event.isTrusted ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.clientY >= buttons.offsetHeight ||
          event.target.closest(interactive)
        )
          return;
        if (event.detail === 2) {
          event.preventDefault();
          window.ipc.postMessage("maximize");
        } else {
          press = [event.clientX, event.clientY];
        }
      });
      window.addEventListener("mouseup", () => {
        press = null;
      });
      window.addEventListener("mousemove", (event) => {
        if (!press || !event.isTrusted || event.buttons !== 1) return;
        if (Math.hypot(event.clientX - press[0], event.clientY - press[1]) < 3) return;
        press = null;
        window.ipc.postMessage("drag");
      });
    },
    { once: true },
  );

  if (test) {
    window.addEventListener("DOMContentLoaded", () => {
      // T3 normalizes custom colors to OKLCH. Compare the actual painted sRGB channels.
      // Sample each token when it changes. A long-lived offscreen canvas can lose
      // its graphics context while the test moves between different pages.
      const verifiedColors = new Map();
      function matches(color, expected) {
        const key = expected.join(",");
        if (verifiedColors.get(key) === color) return true;
        if (!CSS.supports("color", color)) return false;
        const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const actual = ctx.getImageData(0, 0, 1, 1).data;
        if (!expected.every((v, i) => Math.abs(actual[i] - v) <= 1)) return false;
        verifiedColors.set(key, color);
        return true;
      }
      let skipped = false;
      let checked = false;
      let openedTerminal = false;
      let openedThreads = false;
      let promptStep = 0;
      let pluginStep = 0;
      let browserStep = 0;
      let usageStep = 0;
      let lastCheck;
      function step(name) {
        if (name !== lastCheck) window.ipc.postMessage("test:" + name);
        lastCheck = name;
      }
      const id = setInterval(() => {
        const root = document.documentElement;
        if (location.pathname === "/pair") return step("pair");
        const style = getComputedStyle(root);
        if (root.dataset.themeId !== theme.id) return step("theme-id");
        if (!matches(style.getPropertyValue("--app-theme-canvas").trim(), [8, 7, 8]))
          return step("theme-canvas");
        if (!matches(style.getPropertyValue("--app-theme-accent").trim(), [255, 218, 235]))
          return step("theme-accent");
        const caption = document.getElementById("anicode-caption");
        const bounds = caption.getBoundingClientRect();
        if (
          caption.children.length !== 3 ||
          bounds.height !== 40 ||
          bounds.width !== 138 ||
          bounds.top !== 0 ||
          bounds.right !== innerWidth ||
          document.querySelectorAll("#anicode-resize [data-edge]").length !== 8
        )
          return step("frame");
        if (!skipped) {
          const skip = Array.from(document.querySelectorAll("body button")).find(
            (b) => b.textContent.trim() === "Start without an agent",
          );
          if (!skip) return step("welcome");
          step("onboarding");
          skipped = true;
          skip.click();
          return;
        }
        const brand = document.querySelector('a[aria-label="Anicode"]');
        if (
          !brand ||
          !document.querySelector('[aria-label="Go back"]') ||
          !document.querySelector('[aria-label="Go forward"]')
        )
          return step("sidebar");
        if (!allowActivation) {
          if (!document.querySelector('[data-slot="sidebar"]')) return step("empty");
          allowActivation = true;
          void activate();
          return;
        }
        if (
          !document.querySelector("[data-chat-header]") ||
          !document.querySelector('[data-slot="composer-host"]')
        )
          return step("project-chat");
        const panels = document.querySelector("[data-workspace-titlebar-controls].fixed");
        if (panels && panels.getBoundingClientRect().right > bounds.left) return step("overlap");
        if (!openedTerminal) {
          const toggle = document.querySelector('button[aria-label="Toggle terminal drawer"]');
          if (!toggle || toggle.disabled) return step("terminal-button");
          openedTerminal = true;
          toggle.click();
          return;
        }
        if (usageStep === 0) {
          const usage = document.querySelector("[data-anicode-usage-button]");
          if (!usage) return step("usage-button");
          usageStep++;
          usage.click();
          return;
        }
        if (usageStep === 1) {
          const panel = document.querySelector("[data-anicode-usage]");
          if (!panel || panel.clientWidth < 200 || panel.scrollWidth > panel.clientWidth + 1)
            return step("usage-panel");
          const full = panel.querySelector(".ani-full");
          if (!full || !panel.querySelector(".ani-account,.ani-empty")) return step("account-list");
          usageStep++;
          full.click();
          return;
        }
        if (usageStep === 2) {
          const limits = Array.from(
            document.querySelectorAll('[aria-label="Usage metric"] button'),
          ).find((b) => b.textContent.trim() === "Limits");
          if (!limits) return step("usage-page");
          usageStep++;
          limits.click();
          return;
        }
        if (usageStep === 3) {
          // The temporary test profile must never grant usage access.
          const access = document.querySelector('section[aria-labelledby="usage-access-title"]');
          if (access) {
            const decline = Array.from(access.querySelectorAll("button")).find(
              (button) => button.textContent.trim() === "Don't allow",
            );
            if (decline && !decline.disabled) decline.click();
            return step("usage-consent");
          }
          const pooled = document.querySelector(".ani-wide .ani-switch");
          if (!pooled) {
            if (document.body.textContent.includes("environment to see limits"))
              return step("missing-environment");
            return step(
              document.querySelector('[aria-label="Refresh limits"]') ? "account-page" : "metric",
            );
          }
          usageStep++;
          pooled.click();
          return;
        }
        if (usageStep === 4) {
          if (document.querySelector(".ani-wide .ani-switch")?.textContent !== "By account")
            return step("pooled");
          const close = document.querySelector('[data-app-modal] button[aria-label="Close"]');
          if (!close) return step("usage-close");
          usageStep++;
          close.click();
          return;
        }
        if (!checked && document.querySelector("[data-app-modal]")) return step("closing");
        if (!checked) {
          if (!document.querySelector("[data-thread-terminal-drawer]")) return step("terminal");
          const settings = document.querySelector('button[aria-label="Settings"]');
          if (!settings) return step("settings-button");
          checked = true;
          settings.click();
          return;
        }
        if (!document.querySelector("[data-settings-page-scroll], [data-settings-section]"))
          return step("settings");
        if (!openedThreads) {
          const threads = document.querySelector('[data-settings-section="/settings/threads"]');
          if (!threads) return step("threads");
          openedThreads = true;
          threads.click();
          return;
        }
        if (promptStep === 0) {
          if (!document.querySelector('[aria-label="Switch accounts at usage limits"]'))
            return step("limits");
          const providers = document.querySelector('[data-settings-section="/settings/providers"]');
          if (!providers) return step("providers-route");
          promptStep++;
          providers.click();
          return;
        }
        if (promptStep === 1 || promptStep === 2) {
          step("prompt-typing");
          const label = promptStep === 1 ? "Claude system prompt" : "Codex developer prompt";
          const field = document.querySelector(`textarea[aria-label="${label}"]`);
          if (!field || field.disabled) return step("prompt-field");
          if (promptStep === 1) {
            const follow = document.querySelector(
              '[aria-label="Follow saved instructions without reconfirming"]',
            );
            if (follow?.getAttribute("aria-checked") !== "true") return step("prompt-default");
            follow.click();
          }
          const setter = Object.getOwnPropertyDescriptor(
            HTMLTextAreaElement.prototype,
            "value",
          ).set;
          setter.call(field, label + "\nSecond line");
          field.dispatchEvent(new Event("input", { bubbles: true }));
          promptStep++;
          return;
        }
        if (promptStep === 5 || promptStep === 6) {
          step("prompt-files");
          const label = promptStep === 5 ? "Claude system prompt" : "Codex developer prompt";
          const files = new DataTransfer();
          files.items.add(new File(["# Rules\r\n    Keep spacing.\r\n"], "rules.md"));
          files.items.add(new File(["Extra notes 🐦"], "notes.txt"));
          if (promptStep === 5) {
            const picker = document.querySelector(
              `input[type=file][aria-label="Import files for ${label}"]`,
            );
            if (!picker?.multiple || picker.disabled) return step("prompt-picker");
            picker.files = files.files;
            picker.dispatchEvent(new Event("change", { bubbles: true }));
          } else {
            const field = document.querySelector(`textarea[aria-label="${label}"]`);
            if (!field || field.disabled) return step("prompt-drop");
            field.dispatchEvent(
              new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: files }),
            );
          }
          promptStep++;
          return;
        }
        if (promptStep <= 8) {
          const imported = promptStep >= 7;
          const saved = promptStep === 4 || promptStep === 8;
          for (const label of ["Claude system prompt", "Codex developer prompt"]) {
            const field = document.querySelector(`textarea[aria-label="${label}"]`);
            const expected = imported
              ? "# Rules\n    Keep spacing.\n\nExtra notes 🐦"
              : label + "\nSecond line";
            if (field?.value !== expected) return step("prompt-import");
          }
          const save = Array.from(document.querySelectorAll("button")).find(
            (b) => b.textContent.trim() === "Save prompts",
          );
          if (!save || save.disabled !== saved) return step("prompt-save");
          if (!saved) save.click();
          promptStep++;
          return;
        }
        if (browserStep === 0 && !document.querySelector('[aria-label="Plugin account"]'))
          return step("plugin-picker");
        if (platform === "linux" && pluginStep < 3) {
          const picker = document.querySelector('[aria-label="Plugin account"]');
          const claude = Array.from(picker.options).find((o) => o.textContent.startsWith("Claude"));
          if (!claude) return step("plugin-account");
          if (picker.value !== claude.value) {
            picker.value = claude.value;
            picker.dispatchEvent(new Event("change", { bubbles: true }));
            return;
          }
          const button = (name) =>
            Array.from(document.querySelectorAll("button")).find(
              (b) => b.textContent.trim() === name && !b.disabled,
            );
          if (pluginStep === 0) {
            const show = button("Show plugins");
            if (!show) return step("plugin-list");
            pluginStep++;
            show.click();
            return;
          }
          // Only mutate the fake CLI in smoke.py, even when launched manually.
          if (pluginStep === 1) {
            const install = button("Install Ponytail");
            if (!document.body.textContent.includes("demo@anicode-smoke") || !install)
              return step("plugin-fixture");
            pluginStep++;
            install.click();
            return;
          }
          if (!document.body.textContent.includes("ponytail@ponytail"))
            return step("plugin-install");
          pluginStep++;
        }
        if (browserStep === 0) {
          const browser = document.querySelector('[data-settings-section="/settings/browser"]');
          if (!browser) return step("browser-route");
          browserStep++;
          browser.click();
          return;
        }
        if (browserStep === 1) {
          const add = Array.from(document.querySelectorAll("button")).find(
            (b) => b.textContent.trim() === "Add profile",
          );
          if (!add) return step("browser-panel");
          if (document.body.textContent.includes("Only available in the desktop app.")) {
            clearInterval(id);
            return window.ipc.postMessage("test:desktop-only");
          }
          if (
            add.disabled ||
            !document.querySelector('[aria-label="Open links in"]:not(:disabled)')
          )
            return step("profiles-disabled");
          browserStep++;
          add.click();
          return;
        }
        if (!document.querySelector('input[aria-label="Rename New profile"]'))
          return step("add-profile");
        if (!brand.querySelector("img[data-anicode-logo]")?.naturalWidth) return step("icon");
        if (
          getComputedStyle(document.querySelector('[data-slot="sidebar-inner"]'))
            .backgroundImage === "none"
        )
          return step("glass");
        clearInterval(id);
        step("bridge");
        request("OpenExternal", { url: "invalid:" }).then((opened) => {
          if (opened === false) window.ipc.postMessage("rendered");
        });
      }, 300);
    });
  }
}
