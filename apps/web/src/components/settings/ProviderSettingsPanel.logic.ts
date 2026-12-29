import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

export interface ProviderEnvironmentOptionLike {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly pinned?: boolean;
}

export function compareProviderEnvironmentBaseOrder(
  left: ProviderEnvironmentOptionLike,
  right: ProviderEnvironmentOptionLike,
  primaryEnvironmentId: EnvironmentId | null,
): number {
  const leftIsPrimary = left.environmentId === primaryEnvironmentId;
  const rightIsPrimary = right.environmentId === primaryEnvironmentId;
  if (leftIsPrimary !== rightIsPrimary) {
    return leftIsPrimary ? -1 : 1;
  }
  return (
    left.label.localeCompare(right.label) ||
    String(left.environmentId).localeCompare(String(right.environmentId))
  );
}

export function buildProviderEnvironmentOptions<T extends ProviderEnvironmentOptionLike>(
  environments: ReadonlyArray<T>,
  primaryEnvironmentId: EnvironmentId | null,
  environmentIds?: readonly EnvironmentId[],
): ReadonlyArray<T> {
  const allowed = environmentIds ? new Set(environmentIds) : null;
  return environments
    .filter((environment) => !allowed || allowed.has(environment.environmentId))
    .toSorted((left, right) => {
      const leftPinned = left.pinned === true;
      const rightPinned = right.pinned === true;
      if (leftPinned !== rightPinned) {
        return leftPinned ? -1 : 1;
      }
      return compareProviderEnvironmentBaseOrder(left, right, primaryEnvironmentId);
    });
}

export function resolveSelectedProviderEnvironmentId(
  environments: ReadonlyArray<ProviderEnvironmentOptionLike>,
  selectedEnvironmentId: EnvironmentId | null,
  primaryEnvironmentId: EnvironmentId | null,
): EnvironmentId | null {
  if (
    selectedEnvironmentId !== null &&
    environments.some((environment) => environment.environmentId === selectedEnvironmentId)
  ) {
    return selectedEnvironmentId;
  }
  if (
    primaryEnvironmentId !== null &&
    environments.some((environment) => environment.environmentId === primaryEnvironmentId)
  ) {
    return primaryEnvironmentId;
  }
  return (
    environments.toSorted((left, right) =>
      compareProviderEnvironmentBaseOrder(left, right, primaryEnvironmentId),
    )[0]?.environmentId ?? null
  );
}

// Read the batch before changing the draft. A bad file must never leave a partial prompt.
export async function readPromptFiles(
  files: readonly File[],
): Promise<
  { error: "size" } | { error: "file"; name: string } | { error?: undefined; text: string }
> {
  if (files.reduce((total, file) => total + file.size, 0) > 1024 * 1024) {
    return { error: "size" };
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const parts: string[] = [];
  for (const file of files) {
    try {
      const text = decoder.decode(await file.arrayBuffer()).replace(/\r\n?/g, "\n");
      if (!text.trim() || /\p{Cc}/u.test(text.replace(/[\t\n]/g, "")) || text.startsWith("%PDF-")) {
        return { error: "file", name: file.name };
      }
      parts.push(text.replace(/^\n+|\n+$/g, ""));
    } catch {
      return { error: "file", name: file.name };
    }
  }
  return { text: parts.join("\n\n") };
}
