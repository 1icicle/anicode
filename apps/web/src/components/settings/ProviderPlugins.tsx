import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  type ProviderPlugin,
  type ProviderPluginRequest,
  ProviderPluginId,
  ProviderPluginSource,
} from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { PuzzleIcon } from "lucide-react";
import { useState } from "react";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const PONYTAIL = "ponytail@ponytail";
const PONYTAIL_REPO = "DietrichGebert/ponytail";

export function ProviderPlugins({
  environmentId,
  providers,
  activeInstanceId,
  readOnly,
}: {
  environmentId: EnvironmentId;
  providers: readonly ServerProvider[];
  activeInstanceId: string | undefined;
  readOnly: boolean;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const [selection, setSelection] = useState(activeInstanceId);
  const accounts = providers.filter(
    (provider) =>
      provider.enabled && (provider.driver === "codex" || provider.driver === "claudeAgent"),
  );
  const account = accounts.find((provider) => provider.instanceId === selection) ?? accounts[0];
  function accountLabel(provider: ServerProvider) {
    const driver = provider.driver === "codex" ? "Codex" : "Claude";
    const name = provider.displayName?.trim() || provider.instanceId;
    const label =
      name === driver || (driver === "Claude" && name === "Claude Code")
        ? name
        : `${driver} · ${name}`;
    const duplicate = accounts.some(
      (other) =>
        other.instanceId !== provider.instanceId &&
        other.driver === provider.driver &&
        other.displayName === provider.displayName,
    );
    return duplicate ? `${label} (${provider.instanceId})` : label;
  }
  return (
    <SettingsSection
      {...searchableSetting("provider-plugins")}
      icon={<PuzzleIcon className="size-4" />}
      description={gt`Manage plugins for the selected account. Accounts using the same configuration folder share plugins. Only install trusted plugins, since their hooks can run commands.`}
      headerAction={
        account && (
          <select
            aria-label={gt`Plugin account`}
            value={account.instanceId}
            onChange={(event) => setSelection(event.target.value)}
            className="max-w-full rounded-md border border-input bg-background px-2 py-1 text-sm text-foreground"
          >
            {accounts.map((provider) => (
              <option key={provider.instanceId} value={provider.instanceId}>
                {accountLabel(provider)}
              </option>
            ))}
          </select>
        )
      }
    >
      {readOnly || !account?.installed ? (
        <SettingsRow
          title={
            readOnly
              ? gt`Provider management access is required.`
              : gt`Install and enable the provider CLI to manage plugins.`
          }
        />
      ) : (
        <PluginControls key={account.instanceId} account={account} environmentId={environmentId} />
      )}
    </SettingsSection>
  );
}

function PluginControls({
  account,
  environmentId,
}: {
  account: ServerProvider;
  environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const command = useAtomCommand(serverEnvironment.providerPlugins, { reportFailure: false });
  const [plugins, setPlugins] = useState<readonly ProviderPlugin[] | null>(null);
  const [pending, setPending] = useState<ProviderPluginRequest | null>(null);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [pluginId, setPluginId] = useState("");
  const [source, setSource] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const instanceId = account.instanceId;
  const ponytail = plugins?.find((plugin) => plugin.id === PONYTAIL);
  const busy = pending !== null;
  const isClaude = account.driver === "claudeAgent";
  async function run(input: ProviderPluginRequest) {
    if (busy) return;
    setFeedback(null);
    setPending(input);
    setRemoving(null);
    try {
      const result = await command({ environmentId, input });
      if (result._tag === "Failure") {
        if (!isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          setFeedback({
            error: true,
            text:
              error instanceof Error
                ? error.message
                : gt`Could not manage plugins. Check the provider CLI.`,
          });
        }
        return;
      }
      setPlugins(result.value);
      if (input.action === "install" && input.pluginId !== PONYTAIL) {
        setPluginId("");
        setSource("");
      }
      if (input.action !== "list")
        setFeedback({
          error: false,
          text: gt`Plugins updated. Start a new chat to load the changes.`,
        });
    } finally {
      setPending(null);
    }
  }
  const validId = Schema.is(ProviderPluginId)(pluginId.trim());
  const validSource = !source.trim() || Schema.is(ProviderPluginSource)(source.trim());
  return (
    <>
      <SettingsRow
        title="Ponytail"
        description={
          ponytail?.enabled
            ? isClaude
              ? gt`Use /ponytail:ponytail in a new Claude chat to choose a mode.`
              : gt`Open /hooks in Codex for this account and review Ponytail’s hooks. Then start a new chat and use $ponytail:ponytail.`
            : gt`Prefer simple solutions and reuse existing code. Installs from DietrichGebert/ponytail on GitHub.`
        }
        control={
          ponytail ? (
            <span className="text-xs text-muted-foreground">
              {ponytail.enabled ? gt`Installed` : gt`Disabled`}
            </span>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run({
                  action: "install",
                  instanceId,
                  pluginId: PONYTAIL,
                  source: PONYTAIL_REPO,
                })
              }
            >
              {pending?.action === "install" && pending.pluginId === PONYTAIL
                ? gt`Installing…`
                : gt`Install Ponytail`}
            </Button>
          )
        }
      />
      <SettingsRow
        title={gt`Add a plugin`}
        description={gt`Enter the plugin ID. Include the GitHub repository when adding a new marketplace.`}
      >
        <form
          className="mt-2 flex flex-wrap items-end gap-2 pb-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (validId && validSource)
              void run({
                action: "install",
                instanceId,
                pluginId: pluginId.trim(),
                ...(source.trim() ? { source: source.trim() } : {}),
              });
          }}
        >
          <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs text-muted-foreground">
            {gt`Plugin ID`}
            <Input
              disabled={busy}
              value={pluginId}
              maxLength={180}
              placeholder="plugin@marketplace"
              onChange={(e) => setPluginId(e.target.value)}
            />
          </label>
          <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs text-muted-foreground">
            {gt`GitHub repository (optional)`}
            <Input
              disabled={busy}
              value={source}
              maxLength={180}
              placeholder="owner/repository"
              onChange={(e) => setSource(e.target.value)}
            />
          </label>
          <Button size="sm" type="submit" disabled={busy || !validId || !validSource}>
            {pending?.action === "install" && pending.pluginId !== PONYTAIL
              ? gt`Installing…`
              : gt`Install`}
          </Button>
        </form>
        {((pluginId.trim() && !validId) || !validSource) && (
          <p className="pb-1 text-xs text-muted-foreground">{gt`Use plugin@marketplace and a GitHub repository such as owner/repo.`}</p>
        )}
      </SettingsRow>
      <SettingsRow
        title={gt`Installed plugins`}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void run({ action: "list", instanceId })}
          >
            {pending?.action === "list" ? gt`Loading…` : plugins ? gt`Refresh` : gt`Show plugins`}
          </Button>
        }
      >
        {feedback && (
          <p
            role={feedback.error ? "alert" : "status"}
            className={
              feedback.error
                ? "py-2 text-xs text-destructive"
                : "py-2 text-xs text-muted-foreground"
            }
          >
            {feedback.text}
          </p>
        )}
        {plugins?.length === 0 && (
          <p className="py-2 text-xs text-muted-foreground">{gt`No user plugins installed.`}</p>
        )}
        {plugins?.map((plugin) => (
          <div
            key={plugin.id}
            className="flex flex-wrap items-center gap-2 border-t border-border/50 py-2 text-sm"
          >
            <span className="min-w-0 flex-1 wrap-anywhere">
              {plugin.id}{" "}
              <span className="text-xs text-muted-foreground">
                {plugin.version} {!plugin.enabled && gt`Disabled`}
              </span>
            </span>
            {removing === plugin.id ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setRemoving(null)}
                >{gt`Cancel`}</Button>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={() => void run({ action: "remove", instanceId, pluginId: plugin.id })}
                >{gt`Confirm removal`}</Button>
              </>
            ) : (
              <>
                {isClaude && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run({
                        action: plugin.enabled ? "disable" : "enable",
                        instanceId,
                        pluginId: plugin.id,
                      })
                    }
                  >
                    {plugin.enabled ? gt`Disable` : gt`Enable`}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => setRemoving(plugin.id)}
                >{gt`Remove`}</Button>
              </>
            )}
          </div>
        ))}
      </SettingsRow>
    </>
  );
}
