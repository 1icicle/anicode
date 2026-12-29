import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { ProviderPluginRequest } from "@t3tools/contracts/providerSetup";
import { installedPlugins, manageProviderPlugins, marketplaceStatus } from "./providerPlugins.ts";

const instanceId = ProviderInstanceId.make("work");
const input = {
  instanceId,
  action: "install",
  source: "DietrichGebert/ponytail",
  pluginId: "ponytail@ponytail",
} as const;

describe("provider plugins", () => {
  it("accepts a marketplace selector or GitHub repo but rejects arbitrary command input", () => {
    const valid = Schema.is(ProviderPluginRequest);
    assert.isTrue(valid(input));
    assert.isTrue(valid({ ...input, source: "https://github.com/DietrichGebert/ponytail.git" }));
    for (const source of [
      "--help",
      "file:///home/me",
      ".",
      "https://someone@github.com/me/demo",
      "owner/repo#test",
      "user/repo && echo x",
    ]) {
      assert.isFalse(valid({ ...input, source }));
    }
    for (const pluginId of [
      "--x@market",
      "plugin",
      "a b@market",
      "a@market;cmd",
      "user@repo/path",
    ]) {
      assert.isFalse(valid({ ...input, pluginId }));
    }
  });

  it("only exposes user plugins and their public status", () => {
    assert.deepEqual(
      installedPlugins(
        JSON.stringify([
          { id: "h@builtin", scope: "user" },
          { id: "example@team", scope: "project" },
          {
            id: input.pluginId,
            scope: "user",
            version: "5",
            enabled: false,
            installPath: "private",
          },
        ]),
        "claudeAgent",
      ),
      [{ id: input.pluginId, version: "5", enabled: false }],
    );
    assert.deepEqual(
      installedPlugins(
        JSON.stringify({
          installed: [{ pluginId: input.pluginId, enabled: true, source: { url: "private" } }],
          available: [{ pluginId: "other@market" }],
        }),
        "codex",
      ),
      [{ id: input.pluginId, version: null, enabled: true }],
    );
    assert.throws(() => installedPlugins("not json", "codex"));
  });

  it("matches existing official sources and refuses a marketplace with the same name elsewhere", () => {
    const url = "https://github.com/DietrichGebert/ponytail.git";
    assert.equal(
      marketplaceStatus(
        JSON.stringify([{ name: "ponytail", url }]),
        "claudeAgent",
        "ponytail",
        input.source,
      ),
      "matches",
    );
    assert.equal(
      marketplaceStatus(
        JSON.stringify({
          marketplaces: [{ name: "ponytail", marketplaceSource: { source: url } }],
        }),
        "codex",
        "ponytail",
        "other/ponytail",
      ),
      "conflict",
    );
    assert.equal(marketplaceStatus("[]", "claudeAgent", "ponytail", input.source), "missing");
  });

  if (process.platform !== "win32") {
    for (const driver of ["codex", "claudeAgent"] as const) {
      it.effect(`uses the selected ${driver} profile for add, install, list and removal`, () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const homePath = yield* fs.makeTempDirectoryScoped({ prefix: "plugin test " });
          const binaryPath = path.join(homePath, "test cli");
          const entry = {
            driver: ProviderDriverKind.make(driver),
            config: { homePath, binaryPath },
          };
          const isCodex = driver === "codex";
          const marketplace = {
            name: "ponytail",
            url: "https://github.com/DietrichGebert/ponytail.git",
          };
          const record = {
            pluginId: input.pluginId,
            id: input.pluginId,
            scope: "user",
            enabled: true,
            version: "5",
          };
          const listing = (installed: boolean) =>
            JSON.stringify(
              isCodex ? { installed: installed ? [record] : [] } : installed ? [record] : [],
            );
          const markets = JSON.stringify(
            isCodex
              ? {
                  marketplaces: [
                    { name: marketplace.name, marketplaceSource: { source: marketplace.url } },
                  ],
                }
              : [marketplace],
          );
          yield* fs.writeFileString(
            binaryPath,
            `#!/bin/sh
set -eu
cd "$${isCodex ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"}"
case "$*" in
"plugin marketplace list --json") if test -e market; then echo '${markets}'; else echo '${isCodex ? '{"marketplaces":[]}' : "[]"}'; fi ;;
"plugin marketplace add ${marketplace.url}") touch market ;;
"plugin ${isCodex ? "add" : "install"} ${input.pluginId}") test -e market && touch installed ;;
"plugin list --json") if test -e installed; then echo '${listing(true)}'; else echo '${listing(false)}'; fi ;;
"plugin ${isCodex ? "remove" : "uninstall"} ${input.pluginId}${isCodex ? "" : " --keep-data"}") rm installed ;;
*) echo 'private diagnostic' >&2; exit 1 ;;
esac
`,
          );
          yield* fs.chmod(binaryPath, 0o700);
          const run = (request: ProviderPluginRequest) =>
            manageProviderPlugins(request, entry, Effect.die("Custom executable expected"));
          assert.deepEqual(yield* run(input), [
            { id: input.pluginId, version: "5", enabled: true },
          ]);
          assert.isTrue(yield* fs.exists(path.join(homePath, "installed")));
          assert.deepEqual(
            yield* run({ instanceId, action: "remove", pluginId: input.pluginId }),
            [],
          );
          const failure = yield* Effect.flip(run({ ...input, pluginId: "missing@ponytail" }));
          assert.notInclude(failure.message, "private diagnostic");
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      );
    }
  }
});
