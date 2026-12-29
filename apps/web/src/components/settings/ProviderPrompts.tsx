import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import { FileUpIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { readPromptFiles } from "./ProviderSettingsPanel.logic";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

type SharedPrompts = Pick<UnifiedSettings, "claudeSystemPrompt" | "codexDeveloperPrompt">;
type PromptKey = keyof SharedPrompts;

export function ProviderPrompts({
  settings,
  updateSettings,
  readOnly,
}: {
  settings: SharedPrompts & Pick<UnifiedSettings, "promptFollowThrough">;
  updateSettings: ReturnType<typeof useUpdateEnvironmentSettings>;
  readOnly: boolean;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const [draft, setDraft] = useState<Partial<SharedPrompts>>({});
  const [guidance, setGuidance] = useState<boolean | undefined>();
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState<PromptKey | null>(null);
  const [error, setError] = useState<{ key: PromptKey; message: string } | null>(null);
  const inputs = useRef<Partial<Record<PromptKey, HTMLInputElement | null>>>({});
  const disabled = readOnly || saving || reading !== null;
  const fields = [
    {
      key: "claudeSystemPrompt",
      label: gt`Claude system prompt`,
      placeholder: gt`Set Claude’s system prompt…`,
    },
    {
      key: "codexDeveloperPrompt",
      label: gt`Codex developer prompt`,
      placeholder: gt`Give Codex developer instructions…`,
    },
  ] as const;
  const changes = {
    ...(guidance !== undefined && guidance !== settings.promptFollowThrough
      ? { promptFollowThrough: guidance }
      : {}),
    ...Object.fromEntries(
      fields.flatMap(({ key }) => {
        const text = draft[key];
        if (text === undefined) return [];
        const value = text.trim() ? text : "";
        return value === settings[key] ? [] : [[key, value]];
      }),
    ),
  };
  const changed = Object.keys(changes).length > 0;

  async function importFiles(key: PromptKey, files: File[]) {
    if (disabled || files.length === 0) return;
    setError(null);
    setReading(key);
    try {
      const result = await readPromptFiles(files);
      if (result.error === "size") {
        setError({ key, message: gt`Choose up to 1 MiB of text at a time.` });
      } else if (result.error === "file") {
        setError({
          key,
          message: gt`Could not import ${result.name}. Choose nonempty UTF-8 text files. No files were added.`,
        });
      } else {
        setDraft((previous) => ({ ...previous, [key]: result.text }));
      }
    } finally {
      setReading(null);
    }
  }

  return (
    <SettingsSection
      {...searchableSetting("provider-prompts")}
      description={gt`Prompts apply to all current and future accounts on this device. Importing or dropping files replaces the draft. Saving a change starts a fresh session on your next message to that provider. Earlier messages stay visible. Claude’s auto memory is off while a custom prompt is set.`}
      headerAction={
        !readOnly && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground" role="status">
              {!saving && (changed ? gt`Unsaved changes` : saved ? gt`Saved` : null)}
            </span>
            <Button
              size="sm"
              disabled={disabled || !changed}
              onClick={() => {
                setSaving(true);
                updateSettings(changes, {
                  onSaved: () => {
                    setDraft({});
                    setGuidance(undefined);
                    setSaved(true);
                    setSaving(false);
                  },
                  onFailed: () => setSaving(false),
                });
              }}
            >
              {saving ? gt`Saving…` : gt`Save prompts`}
            </Button>
          </div>
        )
      }
    >
      <SettingsRow
        title={gt`Follow saved instructions without reconfirming`}
        description={gt`Treat clear preferences as settled across turns and resumed chats. Required approvals and important missing decisions still apply.`}
        settingKeys={["promptFollowThrough"]}
        control={
          <Switch
            checked={guidance ?? settings.promptFollowThrough}
            disabled={disabled}
            aria-label={gt`Follow saved instructions without reconfirming`}
            onCheckedChange={setGuidance}
          />
        }
      />
      {fields.map(({ key, label, placeholder }) => (
        <SettingsRow
          key={key}
          title={label}
          settingKeys={[key]}
          control={
            !readOnly && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={disabled || !(draft[key] ?? settings[key])}
                  aria-label={gt`Clear ${label}`}
                  onClick={() => {
                    setDraft((previous) => ({ ...previous, [key]: "" }));
                    if (error?.key === key) setError(null);
                  }}
                >
                  {gt`Clear`}
                </Button>
                <input
                  ref={(node) => {
                    inputs.current[key] = node;
                  }}
                  type="file"
                  hidden
                  multiple
                  disabled={disabled}
                  aria-label={gt`Import files for ${label}`}
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = "";
                    void importFiles(key, files);
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  aria-label={gt`Import files for ${label}`}
                  onClick={() => inputs.current[key]?.click()}
                >
                  <FileUpIcon />
                  {reading === key ? gt`Reading…` : gt`Import files`}
                </Button>
              </>
            )
          }
        >
          <div
            className="mt-2 pb-3.5"
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes("Files")) event.preventDefault();
            }}
            onDrop={(event) => {
              if (!event.dataTransfer.files.length) return;
              event.preventDefault();
              event.stopPropagation();
              void importFiles(key, Array.from(event.dataTransfer.files));
            }}
          >
            <Textarea
              rows={4}
              aria-label={label}
              placeholder={placeholder}
              disabled={disabled}
              value={draft[key] ?? settings[key]}
              onChange={(event) => {
                setDraft({ ...draft, [key]: event.target.value });
                if (error?.key === key) setError(null);
              }}
            />
            {error?.key === key && (
              <p role="alert" className="mt-1 text-xs text-destructive">
                {error.message}
              </p>
            )}
          </div>
        </SettingsRow>
      ))}
    </SettingsSection>
  );
}
