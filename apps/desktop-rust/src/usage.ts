import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";

function status(provider: ServerProvider) {
  const limits = provider.usageLimits;
  if (!provider.enabled) return "Disabled";
  if (!provider.installed) return "Provider not installed";
  if (provider.auth.status === "unauthenticated") return "Sign in to see limits";
  if (limits?.needsUsageAccess) return "Allow usage access in Full usage";
  if (limits?.unavailable?.reason === "probeFailed") {
    return limits.windows.length ? "Last known usage" : "Could not refresh";
  }
  if (limits?.zeroSpendCap && !limits.windows.length) return "No spending allowance";
  return limits?.windows.length ? null : "No limits reported";
}

// A provider instance is one sign-in slot. Never pool two workspaces by email.
export function accountRows(presentations: LimitPresentations) {
  return Array.from(presentations).flatMap(([id, view]) =>
    (view.serverConfig?.providers ?? []).flatMap((provider) => {
      const { auth, driver, instanceId, displayName, usageLimits } = provider;
      const email = auth.email?.trim() || undefined;
      const custom = String(instanceId) !== String(driver);
      const agent = driver === "codex" || driver === "claudeAgent";
      if (
        !custom &&
        !email &&
        !usageLimits?.windows.length &&
        !(agent && provider.enabled && (provider.installed || auth.status === "authenticated"))
      )
        return [];
      const plan =
        auth.label?.trim().replace(/\s+subscription$/i, "") ||
        (auth.type === "apiKey" ? "API key" : auth.type === "chatgpt" ? "ChatGPT" : undefined);
      const windows =
        !provider.enabled ||
        !provider.installed ||
        auth.status === "unauthenticated" ||
        usageLimits?.needsUsageAccess ||
        usageLimits?.unavailable?.reason === "unsupported"
          ? []
          : (usageLimits?.windows ?? []);
      return [
        {
          key: JSON.stringify([id, instanceId]),
          driver,
          email,
          plan,
          name: displayName?.trim(),
          location: presentations.size > 1 ? view.entry.target.label : undefined,
          windows,
          notice: status(provider),
          checkedAt: usageLimits?.checkedAt,
        },
      ];
    }),
  );
}

export function windowName(window: ServerProviderUsageWindow) {
  const mins = window.windowDurationMins;
  if (window.kind === "session" && mins && /^session$/i.test(window.label)) {
    return mins % 60 === 0 ? mins / 60 + "h" : mins + "m";
  }
  if (window.kind === "weekly" && !/week|7[ -]?day/i.test(window.label))
    return window.label + " weekly";
  return window.label;
}

export function usagePercent(used: number) {
  if (used > 0 && used < 1) return "<1%";
  if (used > 99.9 && used < 100) return ">99.9%";
  return Math.round(used * 10) / 10 + "%";
}

export function resetLabel(at: string | undefined, now: number) {
  if (!at || !Number.isFinite(Date.parse(at))) return "";
  const minutes = Math.ceil((Date.parse(at) - now) / 60_000);
  if (minutes <= 0) return "Due";
  if (minutes < 60) return minutes + "m";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + "h" + (minutes % 60 ? " " + (minutes % 60) + "m" : "");
  return Math.floor(hours / 24) + "d" + (hours % 24 ? " " + (hours % 24) + "h" : "");
}
