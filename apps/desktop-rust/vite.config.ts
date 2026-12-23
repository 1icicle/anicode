import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import base from "../server/vite.config";

const source = resolve(import.meta.dirname, "../server/src/provider/VendorCliInstallation.ts");
const desktop = {
  name: "anicode-installers",
  enforce: "pre" as const,
  load(id: string) {
    if (resolve(id) === source.replace(/\.ts$/, ".test.ts")) {
      return readFileSync(resolve(import.meta.dirname, "src/installer.test.ts"), "utf8");
    }
    if (resolve(id) !== source) return;
    let code = readFileSync(source, "utf8");
    function replace(from: string, to: string) {
      if (code.split(from).length !== 2)
        throw new Error("Check the desktop installer hook: " + from);
      code = code.replace(from, to);
    }
    // The global Codex junction may already belong to another CODEX_HOME. Link only
    // this app's installation. Non-interactive Windows PowerShell cannot use IE parsing.
    replace(
      'vendorCliInstallCommand(driver, "windows"),',
      `(driver === "codex" || driver === "claudeAgent"
          ? "$PSDefaultParameterValues['Invoke-WebRequest:UseBasicParsing']=$true; "
          : "") +
        (driver === "codex" && process.env.CODEX_HOME
          ? "$env:CODEX_INSTALL_DIR=Join-Path $env:CODEX_HOME 'bin'; "
          : "") + vendorCliInstallCommand(driver, "windows"),`,
    );
    // A previous missing-command result may still be cached when the user hits Retry.
    replace(
      "const existing = yield* verify.pipe(Effect.option);",
      "(yield* CommandResolutionCache).clear(); const existing = yield* verify.pipe(Effect.option);",
    );
    // A nonzero script exit can occur after the binary was installed. Require a successful
    // version probe, otherwise keep the original failure without exposing script output.
    replace(
      "if (scriptFailure === undefined) {",
      `if (scriptFailure && script._tag === "Success" && (driver === "codex" || driver === "claudeAgent")) {
        (yield* CommandResolutionCache).clear();
        const recovered = yield* verify.pipe(Effect.option);
        if (Option.isSome(recovered) && recovered.value.version !== null) return yield* succeed(recovered.value);
      }
      if (scriptFailure === undefined) {`,
    );
    return code;
  },
};

export default {
  ...base,
  plugins: [desktop, ...(base.plugins ?? [])],
  pack: {
    ...base.pack,
    cwd: resolve(import.meta.dirname, "../server"),
    sourcemap: false,
    outDir: resolve(import.meta.dirname, "target/service"),
    plugins: [desktop, ...base.pack.plugins],
  },
};
