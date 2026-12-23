import test from "node:test";
import assert from "node:assert/strict";
import { accountRows, windowName, usagePercent, resetLabel } from "./usage.ts";

const provider = (id, label, windows = []) => ({
  instanceId: id,
  displayName: id,
  driver: "codex",
  enabled: true,
  installed: true,
  auth: { email: "person@example.test", status: "authenticated", label },
  usageLimits: { windows, checkedAt: "2026-12-03T10:00:00Z" },
});
const env = (providers) => ({
  entry: { target: { label: "PC" } },
  connection: { phase: "connected" },
  serverConfig: { providers },
});
const session = {
  id: "primary",
  kind: "session",
  label: "Session",
  windowDurationMins: 300,
  usedPercent: 35,
};
const weekly = {
  id: "secondary",
  kind: "weekly",
  label: "Weekly",
  windowDurationMins: 10080,
  usedPercent: 92,
};

test("same email, separate Business and personal accounts, independent usage", () => {
  const work = provider("work", "ChatGPT Business Subscription", [session, weekly]);
  const plus = provider("personal", "ChatGPT Plus Subscription", [{ ...session, usedPercent: 18 }]);
  const rows = accountRows(
    new Map([
      ["pc", env([work, plus])],
      ["other", env([work])],
    ]),
  );
  assert.equal(rows.length, 3);
  assert.equal(new Set(rows.map((row) => row.key)).size, 3);
  assert.equal(rows[0].email, "person@example.test");
  assert.equal(rows[0].plan, "ChatGPT Business");
  assert.equal(rows[1].plan, "ChatGPT Plus");
  assert.deepEqual(
    rows[0].windows.map((w) => w.usedPercent),
    [35, 92],
  );
  assert.equal(rows[1].windows[0].usedPercent, 18);
});
test("show Claude, access required and signed-out instances, omit untouched defaults", () => {
  const claude = { ...provider("personal", "Claude Max Subscription"), driver: "claudeAgent" };
  const needs = {
    ...provider("custom", "ChatGPT Subscription"),
    usageLimits: { windows: [], needsUsageAccess: true },
  };
  const signedOut = {
    ...provider("other", ""),
    auth: { status: "unauthenticated" },
    usageLimits: undefined,
  };
  const empty = { ...signedOut, instanceId: "codex", displayName: undefined, installed: false };
  const rows = accountRows(new Map([["pc", env([claude, needs, signedOut, empty])]]));
  assert.equal(rows.length, 3);
  assert.equal(rows[0].plan, "Claude Max");
  assert.match(rows[1].notice, /access/i);
  assert.match(rows[2].notice, /sign in/i);
  assert.equal(rows[2].email, undefined);
  assert.ok(rows.every((row) => row.windows.length === 0));
});
test("never infer an hourly window or invent quota before a provider reports it", () => {
  assert.equal(windowName(session), "5h");
  assert.equal(windowName({ ...session, windowDurationMins: 60 }), "1h");
  assert.equal(windowName({ ...session, windowDurationMins: undefined }), "Session");
  assert.equal(windowName(weekly), "Weekly");
  assert.equal(windowName({ ...weekly, label: "Sonnet weekly" }), "Sonnet weekly");
  assert.equal(usagePercent(99.9), "99.9%");
  assert.equal(usagePercent(0), "0%");
  assert.equal(usagePercent(100), "100%");
  assert.equal(usagePercent(0.03), "<1%");
  assert.equal(resetLabel(undefined, 0), "");
  assert.equal(resetLabel("2026-12-03T10:30:00Z", Date.parse("2026-12-03T10:00:00Z")), "30m");
});
test("failed refresh keeps last known usage and marks it stale", () => {
  const p = provider("personal", "ChatGPT Business Premium Subscription", [session]);
  p.usageLimits.unavailable = { reason: "probeFailed" };
  const [row] = accountRows(new Map([["pc", env([p])]]));
  assert.equal(row.plan, "ChatGPT Business Premium");
  assert.equal(row.windows.length, 1);
  assert.match(row.notice, /last|stale/i);
});
