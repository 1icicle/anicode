import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { CLAUDE_ACCOUNT_HOMES, CODEX_ACCOUNT_HOMES } from "@t3tools/contracts/settings";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { accountHostEnvironment, prepareAccountHome } from "./accountHome.ts";

it.layer(NodeServices.layer)("account sign-ins", (it) => {
  it.effect("prepares independent homes without inheriting the host login", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "t3-account-homes-" });
      const host = {
        CODEX_HOME: "default",
        OPENAI_API_KEY: "host",
        CLAUDE_CONFIG_DIR: "default",
        CLAUDE_CODE_OAUTH_TOKEN: "host",
        PATH: "cli",
      };
      const instance = ProviderInstanceId.make("extra");
      for (const prefix of [CODEX_ACCOUNT_HOMES, CLAUDE_ACCOUNT_HOMES]) {
        const directory = prefix + "0935b197-462f-4ac3-93c5-737341c6b564";
        yield* prepareAccountHome(directory, instance).pipe(
          Effect.provideService(HostProcess.HomeDirectory, home),
        );
        expect(yield* fs.readDirectory(expandHomePath(directory, home))).toEqual([]);
        const env = accountHostEnvironment(directory, host);
        expect(env.PATH).toBe("cli");
        expect(
          env[prefix === CODEX_ACCOUNT_HOMES ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"],
        ).toBeUndefined();
        expect(
          env[prefix === CODEX_ACCOUNT_HOMES ? "OPENAI_API_KEY" : "CLAUDE_CODE_OAUTH_TOKEN"],
        ).toBeUndefined();
      }
      expect(accountHostEnvironment("", host)).toBe(host);
      expect(accountHostEnvironment("~/.claude-work", host)).toBe(host);
      expect(host.OPENAI_API_KEY).toBe("host");
      expect(host.CLAUDE_CODE_OAUTH_TOKEN).toBe("host");
    }),
  );
});
