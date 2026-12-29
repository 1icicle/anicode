// Loaded in the server package by vite.config.ts, only for the desktop build.
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { join } from "node:path";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as Installer from "./VendorCliInstallation.ts";

for (const driver of ["codex", "claudeAgent"] as const) {
  for (const writesBinary of [true, false]) {
    it.live(driver + (writesBinary ? " recovers after exit 1" : " reports genuine failure"), () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const dir = yield* fs.makeTempDirectoryScoped({ prefix: "ani-installer-" });
        const binary = driver === "codex" ? "codex" : "claude";
        const target = join(dir, process.platform === "win32" ? binary + ".exe" : binary);
        const service = yield* Installer.make({
          scriptCommand: () => ({
            command: process.execPath,
            args: [
              "-e",
              (writesBinary
                ? 'require("node:fs").copyFileSync(process.execPath, process.argv[1]);'
                : "") + 'console.error("private-output"); process.exit(1)',
              target,
            ],
          }),
        });
        const start = yield* service.start({
          driver,
          env: { PATH: dir, SystemRoot: process.env.SystemRoot, PATHEXT: ".EXE" },
        });
        const done = yield* service.changes(driver).pipe(
          Stream.filter(
            (s) => s.operationId === start.operationId && ["succeeded", "failed"].includes(s.phase),
          ),
          Stream.runHead,
          Effect.map(Option.getOrThrow),
        );
        if (writesBinary) {
          assert.strictEqual(done.phase, "succeeded");
          assert.strictEqual(done.installedVersion, process.versions.node);
        } else {
          assert.strictEqual(done.phase, "failed");
          assert.ok(done.message?.includes("exit code 1"));
          assert.ok(!done.message?.includes("private-output"));
        }
      }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
    );
  }
}
