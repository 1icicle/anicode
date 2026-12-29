import type { ProviderInstanceConfig } from "@t3tools/contracts/providerInstance";
import {
  ProviderPluginId,
  ProviderPluginRequest,
  ProviderSetupError,
  type ProviderPlugin,
} from "@t3tools/contracts/providerSetup";
import {
  ClaudeSettings,
  CodexSettings,
  resolveProviderInstanceEnabled,
} from "@t3tools/contracts/settings";
import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import {
  mergeProviderInstanceEnvironment,
  withVendorCliInstallPath,
} from "@t3tools/provider-core/server/instanceEnvironment";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveCommandPath, resolveSpawnCommand } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { accountHostEnvironment } from "./Drivers/accountHome.ts";
import { makeClaudeEnvironment, mergeClaudeProcessEnvironment } from "./Drivers/ClaudeHome.ts";
import { resolveCodexHomeLayout, withCodexSqliteHome } from "./Drivers/CodexHomeLayout.ts";

type Driver = "codex" | "claudeAgent";
const record = Schema.Record(Schema.String, Schema.Unknown);
const pluginRows = Schema.Array(record);
const parseRecords = (text: string, driver: Driver, key: string) => {
  const json: unknown = JSON.parse(text);
  return Schema.decodeUnknownSync(pluginRows)(
    driver === "codex" && Schema.is(record)(json) ? json[key] : json,
  );
};

export function installedPlugins(text: string, driver: Driver): ProviderPlugin[] {
  const rows = parseRecords(text, driver, "installed");
  const plugins: ProviderPlugin[] = [];
  for (const row of rows) {
    if (driver === "claudeAgent" && row.scope !== "user") continue;
    const id = driver === "codex" ? row.pluginId : row.id;
    if (!Schema.is(ProviderPluginId)(id) || id.endsWith("@builtin") || row.installed === false)
      continue;
    plugins.push({
      id,
      version: typeof row.version === "string" && row.version !== "unknown" ? row.version : null,
      enabled: row.enabled !== false,
    });
  }
  return plugins.sort((a, b) => a.id.localeCompare(b.id));
}

const githubRepo = (input: string) =>
  input
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/i, "");

export function marketplaceStatus(text: string, driver: Driver, name: string, source: string) {
  const row = parseRecords(text, driver, "marketplaces").find((item) => item.name === name);
  if (!row) return "missing";
  const remote =
    driver === "codex"
      ? Schema.is(record)(row.marketplaceSource)
        ? row.marketplaceSource.source
        : undefined
      : (row.url ?? row.repo);
  return typeof remote === "string" &&
    githubRepo(remote).toLowerCase() === githubRepo(source).toLowerCase()
    ? "matches"
    : "conflict";
}

// Use the same instance environment and home as provider sessions. No user-supplied command,
// launch arguments or shell fragments are accepted by this RPC.
export const manageProviderPlugins = Effect.fn("ProviderPlugins.manage")(function* (
  input: ProviderPluginRequest,
  entry: ProviderInstanceConfig,
  managedCodex: Effect.Effect<string, unknown, Scope.Scope>,
) {
  const fail = (detail: string) =>
    new ProviderSetupError({ instanceId: input.instanceId, operation: "plugins", detail });
  const driver: string = entry.driver;
  if (
    !Schema.is(ProviderPluginRequest)(input) ||
    !resolveProviderInstanceEnabled(entry) ||
    (driver !== "codex" && driver !== "claudeAgent")
  ) {
    return yield* fail("Choose an enabled Claude or Codex account and a valid plugin ID.");
  }
  if (input.action !== "list" && input.pluginId.endsWith("@builtin")) {
    return yield* fail("Built-in plugins are managed by the provider.");
  }
  const home = yield* HostProcess.HomeDirectory;
  const host = yield* HostProcess.Environment;
  const invalid = () => fail("Check the account’s CLI and home settings.");
  let binary: string;
  let env: NodeJS.ProcessEnv;
  if (driver === "codex") {
    const config = yield* Schema.decodeUnknownEffect(CodexSettings)(entry.config ?? {}).pipe(
      Effect.mapError(invalid),
    );
    binary =
      config.setupMode === "managed"
        ? yield* managedCodex.pipe(
            Effect.mapError(() => fail("Install Codex before managing plugins.")),
          )
        : expandHomePath(config.binaryPath || "codex", home);
    const base = yield* withVendorCliInstallPath(
      yield* mergeProviderInstanceEnvironment(
        entry.environment,
        accountHostEnvironment(config.homePath, host),
      ),
    );
    const layout = yield* resolveCodexHomeLayout({
      ...config,
      homePath: config.homePath || base.CODEX_HOME || "",
    });
    env = {
      ...withCodexSqliteHome(layout, base),
      CODEX_HOME: layout.effectiveHomePath ?? layout.sharedHomePath,
    };
  } else {
    const config = yield* Schema.decodeUnknownEffect(ClaudeSettings)(entry.config ?? {}).pipe(
      Effect.mapError(invalid),
    );
    binary = expandHomePath(config.binaryPath || "claude", home);
    env = yield* makeClaudeEnvironment(
      config,
      yield* mergeClaudeProcessEnvironment(config, entry.environment, host),
    );
  }
  env = { ...env, GIT_TERMINAL_PROMPT: "0" };
  const executable = yield* resolveCommandPath(binary, { env });
  if (!executable)
    return yield* fail("Install or update the selected provider CLI in Providers first.");
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const run = Effect.fnUntraced(
    function* (args: string[], detail: string) {
      const spawn = yield* resolveSpawnCommand(executable, ["plugin", ...args], { env });
      const child = yield* spawner.spawn(
        ChildProcess.make(spawn.command, spawn.args, {
          env,
          extendEnv: false,
          shell: spawn.shell,
          cwd: home,
          stdin: "ignore",
          forceKillAfter: "2 seconds",
        }),
      );
      const [output, , code] = yield* Effect.all(
        [
          collectUint8StreamText({ stream: child.stdout, maxBytes: 4 * 1024 * 1024 }),
          collectUint8StreamText({ stream: child.stderr, maxBytes: 1024 }),
          child.exitCode,
        ],
        { concurrency: "unbounded" },
      );
      // CLI diagnostics can contain local paths and credentials. Only return parsed, public fields.
      if (Number(code) !== 0 || output.truncated) return yield* fail(detail);
      return output.text;
    },
    Effect.scoped,
    Effect.timeout("150 seconds"),
    Effect.mapError((error) =>
      error instanceof ProviderSetupError
        ? error
        : fail("Plugin command failed or timed out. Check your CLI version and network."),
    ),
  );

  if (input.action === "install") {
    const source = input.source;
    if (source) {
      const name = input.pluginId.split("@")[1]!;
      const checkSource = Effect.fnUntraced(function* () {
        const text = yield* run(
          ["marketplace", "list", "--json"],
          "Could not list marketplaces. Update your provider CLI.",
        );
        return yield* Effect.try({
          try: () => marketplaceStatus(text, driver, name, source),
          catch: invalid,
        });
      });
      const status = yield* checkSource();
      if (status === "conflict")
        return yield* fail(
          "This marketplace name already points to a different source. Check the repository before installing.",
        );
      if (status === "missing") {
        yield* run(
          ["marketplace", "add", `https://github.com/${githubRepo(source)}.git`],
          "Could not add the marketplace. Check Git, network access and the repository.",
        );
        if ((yield* checkSource()) !== "matches")
          return yield* fail(
            "This repository does not provide the requested marketplace. Check the name after @.",
          );
      }
    }
    yield* run(
      [driver === "codex" ? "add" : "install", input.pluginId],
      "Could not install this plugin. Check the plugin ID, marketplace and provider policy.",
    );
  } else if (input.action === "remove") {
    yield* run(
      driver === "codex"
        ? ["remove", input.pluginId]
        : ["uninstall", input.pluginId, "--keep-data"],
      "Could not remove this plugin from the selected account.",
    );
  } else if (input.action !== "list") {
    if (driver !== "claudeAgent") return yield* fail("This CLI does not support toggling plugins.");
    yield* run(
      [input.action, input.pluginId],
      "Could not change this plugin. Check the provider settings.",
    );
  }
  const text = yield* run(
    ["list", "--json"],
    "Could not list plugins. Update the provider CLI and try again.",
  );
  const plugins = yield* Effect.try({
    try: () => installedPlugins(text, driver),
    catch: () => fail("Unexpected plugin list. Check the CLI version."),
  });
  if (input.action !== "list") {
    const match = plugins.find((plugin) => plugin.id === input.pluginId);
    if (
      input.action === "remove"
        ? match !== undefined
        : !match ||
          (input.action === "enable" && !match.enabled) ||
          (input.action === "disable" && match.enabled)
    ) {
      return yield* fail(
        "The provider did not confirm the change. Refresh the list to check its status.",
      );
    }
  }
  return plugins;
});
