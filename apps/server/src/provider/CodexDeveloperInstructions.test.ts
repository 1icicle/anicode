import * as NodeAssert from "node:assert/strict";
import { describe, it } from "vite-plus/test";

import {
  buildCodexAdditionalContext,
  buildCodexDeveloperPrompt,
  CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES,
} from "./CodexDeveloperInstructions.ts";

describe("buildCodexAdditionalContext", () => {
  it("keeps every entry within Codex's per-entry cap with browser and device tools", () => {
    const context = buildCodexAdditionalContext(
      { model: "custom-model", modelName: "Custom 🦊 Model", reasoningEffort: "xhigh" },
      { browser: true, device: true },
    );

    for (const [key, entry] of Object.entries(context)) {
      // Codex counts ceil(UTF-8 bytes / 4) tokens, excluding keys and wrappers.
      const bytes = Buffer.byteLength(entry.value, "utf8");
      const limit = CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES;
      NodeAssert.ok(
        bytes <= limit,
        `${key}: ${bytes} UTF-8 bytes exceeds Codex's ${limit}-byte per-entry cap by ${bytes - limit} bytes; split the instructions into separate entries to avoid silent truncation`,
      );
    }
  });
});

describe("buildCodexDeveloperPrompt", () => {
  it("keeps long Markdown and multi-byte characters intact in ordered developer sections", () => {
    const prompt = "a".repeat(3999) + "🚀" + "\n## 次の手順\n- A longer rule. ".repeat(2400);
    const context = buildCodexDeveloperPrompt(prompt);
    const keys = Object.keys(context)
      .filter((key) => key.startsWith("anicode_developer_prompt_"))
      .sort();
    NodeAssert.ok(keys.length > 10);
    const parts = keys.map((key) => context[key]!);
    for (const part of parts) {
      NodeAssert.equal(part.kind, "application");
      NodeAssert.ok(Buffer.byteLength(part.value) <= CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES);
    }
    NodeAssert.equal(parts.map((part) => part.value).join(""), prompt);
  });

  it("adds nothing when the user has never configured a prompt", () => {
    NodeAssert.deepEqual(buildCodexDeveloperPrompt(undefined), {});
  });
});
