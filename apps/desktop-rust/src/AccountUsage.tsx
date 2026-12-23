import { useAtomValue } from "@effect/atom-react";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";
import {
  ChartNoAxesColumnIcon,
  ArrowUpRightIcon,
  EyeIcon,
  EyeOffIcon,
  RotateCwIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { environmentPresentations } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { SidebarMenuItem, SidebarMenuButton } from "~/components/ui/sidebar";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";
import { accountRows, windowName, usagePercent, resetLabel } from "anicode:usage";

function Accounts({ presentations }: { presentations: LimitPresentations }) {
  const broadcast = useClientSettings((settings) => settings.broadcastMode);
  const [hidden, setHidden] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const rows = accountRows(presentations);
  if (!rows.length)
    return <p className="ani-empty">Sign in under Settings → Providers to see account limits.</p>;
  return (
    <>
      <div className="ani-legend">
        <span>
          {rows.length} {rows.length === 1 ? "account" : "accounts"}
        </span>
        {!broadcast && rows.some((row) => row.email) && (
          <button
            type="button"
            aria-label={hidden ? "Show email addresses" : "Hide email addresses"}
            onClick={() => setHidden(!hidden)}
          >
            {hidden ? <EyeIcon /> : <EyeOffIcon />}
          </button>
        )}
        <span>Used</span>
        <span>Resets in</span>
      </div>
      <div className="ani-rows">
        {rows.map((row, index) => {
          const driver = providerClients.get(row.driver)?.label ?? String(row.driver);
          const identity =
            hidden || broadcast ? driver + " " + (index + 1) : row.email || row.name || driver;
          const custom =
            row.name && row.name !== identity && row.name !== driver && !hidden && !broadcast;
          const tooltip = row.checkedAt
            ? "Checked " + new Date(row.checkedAt).toLocaleString()
            : undefined;
          return (
            <section className="ani-account" key={row.key} aria-label={identity}>
              <div className="ani-identity">
                <ProviderInstanceIcon
                  driverKind={row.driver}
                  displayName={driver}
                  showBadge={false}
                  className="size-4"
                  iconClassName="size-4"
                />
                <span className="ani-email" title={identity}>
                  {identity}
                </span>
                <span className="ani-plan" title={row.plan ?? "Plan not reported"}>
                  {row.plan ?? "Plan unknown"}
                </span>
              </div>
              {(custom || row.location) && !hidden && !broadcast && (
                <div className="ani-note">
                  {[custom && row.name, row.location].filter(Boolean).join(" · ")}
                </div>
              )}
              {row.notice && (
                <div className="ani-note" title={tooltip}>
                  {row.notice}
                </div>
              )}
              {row.windows.map((w) => {
                const title = windowName(w);
                const reset = resetLabel(w.resetsAt, now);
                return (
                  <div key={w.id} className="ani-window" title={tooltip}>
                    <span title={title}>{title}</span>
                    <meter min="0" max="100" value={w.usedPercent} aria-label={title + " used"} />
                    <strong>{usagePercent(w.usedPercent)}</strong>
                    <time
                      dateTime={w.resetsAt}
                      title={
                        w.resetsAt ? new Date(w.resetsAt).toLocaleString() : "Reset not reported"
                      }
                    >
                      {reset || "—"}
                    </time>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </>
  );
}

function QuickUsage({ onFull }: { onFull: () => void }) {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function refresh(automatic: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      const results = await Promise.allSettled(
        Array.from(presentations, ([environmentId, presentation]) => {
          if (presentation.connection.phase !== "connected" || !presentation.serverConfig) return;
          return refreshUsageLimits(
            environmentId,
            () =>
              refreshProviders({
                environmentId,
                input: { limitsOnly: true, fresh: !automatic },
              }),
            automatic,
          );
        }),
      );
      setFailed(results.some((r) => r.status === "rejected" || r.value?._tag === "Failure"));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void refresh(true);
  }, []);
  return (
    <div className="ani-usage" data-anicode-usage="">
      <div className="ani-head">
        <PopoverTitle>Account usage</PopoverTitle>
        <button
          type="button"
          aria-label="Refresh account usage"
          disabled={busy}
          onClick={() => void refresh(false)}
        >
          <RotateCwIcon />
        </button>
      </div>
      {failed && (
        <div role="status" className="ani-note">
          Refresh failed. Showing saved readings.
        </div>
      )}
      <Accounts presentations={presentations} />
      <button type="button" className="ani-full" onClick={onFull}>
        Full usage <ArrowUpRightIcon />
      </button>
    </div>
  );
}

export function UsageButton({ onFull }: { onFull: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <SidebarMenuItem className="shrink-0">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <SidebarMenuButton
              size="icon"
              aria-label="Usage"
              title="Account usage"
              data-anicode-usage-button=""
            />
          }
        >
          <ChartNoAxesColumnIcon />
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" sideOffset={8} width="lg" padding="none">
          {open && (
            <QuickUsage
              onFull={() => {
                setOpen(false);
                onFull();
              }}
            />
          )}
        </PopoverPopup>
      </Popover>
    </SidebarMenuItem>
  );
}

// Keep T3's pooled totals, credit controls and external links one click away.
export function AccountLimits({
  presentations,
  children,
}: {
  presentations: LimitPresentations;
  children: ReactNode;
}) {
  const [pooled, setPooled] = useState(false);
  return (
    <div className="ani-usage ani-wide">
      <div className="ani-head">
        <strong>{pooled ? "Pooled limits" : "Account usage"}</strong>
        <button type="button" className="ani-switch" onClick={() => setPooled(!pooled)}>
          {pooled ? "By account" : "Pooled limits"}
        </button>
      </div>
      {pooled ? children : <Accounts presentations={presentations} />}
    </div>
  );
}
