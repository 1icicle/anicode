import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import webConfig from "../web/vite.config";

// Compile the original components into a separate client. Authentication, networking,
// provider routing and browser sessions keep using the local service's supported APIs.
const desktopControls = new Set([
  "routes/__root.tsx",
  "routes/_chat.index.tsx",
  "components/AppSidebarLayout.tsx",
  "components/Sidebar.tsx",
  "components/ChatView.tsx",
  "components/RightPanelTabs.tsx",
  "components/DiffPanelShell.tsx",
  "components/ThreadRouteView.tsx",
  "components/NoActiveThreadState.tsx",
  "components/NoProjectsHero.tsx",
  "components/onboarding/WelcomePage.tsx",
  "components/chat/LinkedThreadPage.tsx",
  "components/issue/IssuesPage.tsx",
  "components/pullRequest/PullRequestsPage.tsx",
  "components/workflows/WorkflowsPage.tsx",
]);
const logo = readFileSync(resolve(import.meta.dirname, "brand/anicode.png")).toString("base64");

function adapt(source: string, file: string) {
  const replace = (pattern: RegExp | string, to: string) => {
    const next = source.replace(pattern, to);
    if (next === source) throw new Error(`Check Anicode desktop integration in ${file}`);
    source = next;
  };
  if (desktopControls.has(file)) {
    replace(
      /import \{ isElectron \} from "[^"]+\/env";/,
      "const isElectron = Boolean(window.anicode);",
    );
  } else if (file === "branding.ts") {
    replace(
      "window.desktopBridge?.getAppBranding() ?? null",
      '{baseName:"Anicode",displayName:"Anicode",stageLabel:"Latest"}',
    );
  } else if (file === "components/sidebar/SidebarChrome.tsx") {
    replace(
      'import { T3Wordmark } from "../T3Wordmark";',
      'import { UsageButton } from "anicode:panel";',
    );
    replace(
      /<SidebarUtilityItem\s+icon=\{<ChartNoAxesColumnIcon \/>\}\s+label=\{gt`Usage`\}\s+onClick=\{handleUsageClick\}\s*\/>/,
      "<UsageButton onFull={handleUsageClick} />",
    );
    replace("aria-label={gt`T3 Code home`}", 'aria-label="Anicode"');
    replace(
      /<T3Wordmark aria-label="T3"[^>]+\/>[\s\S]+?<\/span>/,
      `<img data-anicode-logo="" width="20" height="20" alt="" src="data:image/png;base64,${logo}" /><span style={{fontWeight:600,letterSpacing:"-0.02em"}}>Anicode</span>`,
    );
    replace("items-baseline gap-1 text-sm", "items-center gap-1 text-sm");
  } else if (file === "components/usage/UsageLimits.tsx") {
    source = 'import { AccountLimits } from "anicode:panel";\n' + source;
    replace(
      "return <UsageLimitsPooled presentations={selected} now={now} />;",
      "return <AccountLimits presentations={selected}><UsageLimitsPooled presentations={selected} now={now} /></AccountLimits>;",
    );
  } else if (file === "localApi.ts") {
    replace(
      "if (!window.desktopBridge) return null;",
      "if (window.anicode) return window.anicode.pickFolder(options); if (!window.desktopBridge) return null;",
    );
    replace(
      "if (!isWebUrl(url))",
      "if (window.anicode && isWebUrl(url)) return window.anicode.openExternal(url); if (!isWebUrl(url))",
    );
  } else if (file === "components/CommandPalette.tsx") {
    replace("window.desktopBridge !== undefined;", "window.anicode?.pickFolder !== undefined;");
  } else if (file === "components/desktop/DesktopAppActivationCoordinator.tsx") {
    replace("window.desktopBridge?.appActivation", "window.anicode?.appActivation");
  } else if (file === "threadPopoutStore.ts") {
    replace(
      "threadPopoutsSupported = isElectron;",
      "threadPopoutsSupported = Boolean(window.anicode);",
    );
    replace("void window.desktopBridge?.revealThreadPopout(popout.name)", "popout.window.focus()");
  } else if (
    file === "components/ThreadPopoutHost.tsx" ||
    file === "components/chat/ThreadHandoffDialog.tsx" ||
    file === "components/ThreadNotificationCoordinator.tsx"
  ) {
    replace(/window\.desktopBridge\?\.revealWindow\(\)/g, "window.anicode?.revealWindow()");
  } else if (file === "components/chat/ChatComposer.tsx") {
    replace(
      "const pickFolder = window.desktopBridge?.pickFolder;",
      "const pickFolder = window.anicode?.pickFolder;",
    );
    replace(
      "isDesktopRenderer: window.desktopBridge !== undefined,",
      "isDesktopRenderer: Boolean(window.anicode),",
    );
  } else if (file === "components/settings/IntegrationsSettings.tsx") {
    // Server tabs already persist profiles, link routing and browser defaults. Leave the
    // Electron bridge absent so the client continues to stream from the local browser.
    replace(
      "const desktopOnly = !isElectron;",
      "const desktopOnly = !isElectron && !window.anicode;",
    );
    replace('app: "T3 Code",', 'app: "Anicode",');
    replace(
      /<Menu onOpenChange=\{\(open\) => open && loadSources\(\)\}>[\s\S]*?<\/Menu>/,
      '<Button size="sm" variant="outline" disabled={profileWritesDisabled || atProfileLimit} onClick={() => createProfile(gt`New profile`)}><PlusIcon/><T>Add profile</T></Button>',
    );
    replace(
      "<BrowserRecordingInputSettings disabled={desktopOnly} />",
      "{previewBridge && <BrowserRecordingInputSettings disabled={desktopOnly} />}",
    );
  } else if (file === "components/settings/SettingsPanels.tsx") {
    replace(
      /isElectron \? \(\s*<SettingsRow\s+\{\.\.\.setting\("host-request-notifications"\)/,
      'window.anicode ? (<SettingsRow {...setting("host-request-notifications")',
    );
  } else return;
  return source;
}

export default async function build(env: Parameters<typeof webConfig>[0]) {
  const base = await webConfig(env);
  return {
    ...base,
    plugins: [
      {
        name: "anicode-desktop",
        enforce: "pre",
        resolveId(id: string) {
          if (id === "anicode:panel")
            return resolve(import.meta.dirname, "../web/src/AnicodeUsage.tsx");
          if (id === "anicode:usage") return resolve(import.meta.dirname, "src/usage.ts");
        },
        load(id: string) {
          if (id.replaceAll("\\", "/").endsWith("/apps/web/src/AnicodeUsage.tsx")) {
            return readFileSync(resolve(import.meta.dirname, "src/AccountUsage.tsx"), "utf8");
          }
          const path = id.replaceAll("\\", "/").split("/apps/web/src/")[1];
          if (!path || !/^[\w./-]+\.tsx?$/.test(path) || id.startsWith("\0")) return;
          if (
            desktopControls.has(path) ||
            [
              "branding.ts",
              "localApi.ts",
              "components/sidebar/SidebarChrome.tsx",
              "components/usage/UsageLimits.tsx",
              "components/CommandPalette.tsx",
              "components/chat/ChatComposer.tsx",
              "components/settings/SettingsPanels.tsx",
              "components/settings/IntegrationsSettings.tsx",
              "threadPopoutStore.ts",
              "components/ThreadPopoutHost.tsx",
              "components/chat/ThreadHandoffDialog.tsx",
              "components/ThreadNotificationCoordinator.tsx",
              "components/desktop/DesktopAppActivationCoordinator.tsx",
            ].includes(path)
          )
            return adapt(readFileSync(id, "utf8"), path);
        },
        transformIndexHtml(html: string) {
          return html.replace(/T3 Code(?: \(Beta\))?/g, "Anicode");
        },
      },
      ...base.plugins,
    ],
    build: {
      ...base.build,
      outDir: resolve(import.meta.dirname, "target/client"),
      emptyOutDir: true,
    },
  };
}
