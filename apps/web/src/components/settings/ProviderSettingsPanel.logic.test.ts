import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  buildProviderEnvironmentOptions,
  readPromptFiles,
  resolveSelectedProviderEnvironmentId,
} from "./ProviderSettingsPanel.logic";

describe("buildProviderEnvironmentOptions", () => {
  it("orders pinned environments ahead of the primary and unpinned environments", () => {
    const primary = EnvironmentId.make("env-primary");
    const alpha = EnvironmentId.make("env-alpha");
    const zeta = EnvironmentId.make("env-zeta");
    const beta = EnvironmentId.make("env-beta");

    const ordered = buildProviderEnvironmentOptions(
      [
        { environmentId: alpha, label: "Alpha" },
        { environmentId: primary, label: "Primary" },
        { environmentId: zeta, label: "Zeta", pinned: true },
        { environmentId: beta, label: "Beta", pinned: true },
      ],
      primary,
    );

    expect(ordered.map((env) => env.environmentId)).toEqual([beta, zeta, primary, alpha]);
    // Implicit selection ignores pin order so pinning does not silently switch the active server.
    expect(resolveSelectedProviderEnvironmentId(ordered, null, null)).toBe(alpha);
  });
});

describe("readPromptFiles", () => {
  it("combines Markdown and other UTF-8 files in selection order and preserves indentation", async () => {
    const files = [
      new File(["\uFEFF    code\r\n# Rules\r\n"], "rules.md"),
      new File(["- Do this first.\n- Then this. 🐦\n"], "instructions.txt"),
      new File(["enabled = true"], "extra.toml"),
    ];
    await expect(readPromptFiles(files)).resolves.toEqual({
      text: "    code\n# Rules\n\n- Do this first.\n- Then this. 🐦\n\nenabled = true",
    });
  });

  it.each(["", " \n ", "x\0y", "%PDF-1.7", new Uint8Array([0xff, 0xfe])])(
    "rejects an empty or binary file without importing a partial batch (%#)",
    async (content) => {
      await expect(
        readPromptFiles([new File(["good"], "good.md"), new File([content], "bad.bin")]),
      ).resolves.toEqual({ error: "file", name: "bad.bin" });
    },
  );

  it("checks the combined size before reading files", async () => {
    const two = new File(["x".repeat(512 * 1024 + 1)], "large.md");
    await expect(readPromptFiles([two, two])).resolves.toEqual({ error: "size" });
  });
});
