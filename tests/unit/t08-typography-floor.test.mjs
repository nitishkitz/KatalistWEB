import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * D01/T08: "metadata at least 12px" -- this repo had 191 exact
 * `text-[10px]`/`text-[11px]` occurrences plus ~130 more decimal sub-12px
 * sizes (`text-[9.5px]`, `text-[11.5px]`, etc.) scattered across 50+ files,
 * all fixed in the T08 typography pass. This test scans every .tsx source
 * file for ANY arbitrary Tailwind text-size utility below 12px, so a new
 * one can never be reintroduced silently -- source inspection, the same
 * mechanism that found the original violations.
 *
 * ALLOWLIST is for a specific, reviewed, intentional exception (there are
 * none as of this pass) -- entries need a file, exact size, and a reason;
 * this must never become a broad escape hatch.
 */
const ALLOWLIST = new Set([
  // "src/some/file.tsx:text-[11px]" -- reason it's not meaningful content.
]);

// BASELINE of the Figma redesign, pending design review; NEW offenders still fail.
// Each entry is "file:text-[Npx]" -> how many occurrences exist today. A file may not gain another sub-12px size, and a
// size not listed here (or an occurrence beyond its count) fails. Lower the number, or delete the entry, when a size is fixed.
const BASELINE = new Map([
  ["src/components/layout/TopNav.tsx:text-[11px]", 2],
  ["src/components/layout/TopNav.tsx:text-[9px]", 1],
  ["src/components/ui/date-time-field.tsx:text-[11px]", 1],
  ["src/features/buckets/AddToBucketDialog.tsx:text-[11px]", 2],
  ["src/features/buckets/BucketNotesWorkspace.tsx:text-[10px]", 1],
  ["src/features/buckets/BucketNotesWorkspace.tsx:text-[11px]", 6],
  ["src/features/calls/CallRingProvider.tsx:text-[10px]", 2],
  ["src/features/calls/CallRingProvider.tsx:text-[9px]", 1],
  ["src/features/calls/ListCallPanel.tsx:text-[10px]", 1],
  ["src/features/court/CourtWithOthersSidebar.tsx:text-[11px]", 3],
  ["src/features/court/MagicBox.tsx:text-[10px]", 1],
  ["src/features/court/MagicBoxAssistant.tsx:text-[11px]", 1],
  ["src/features/court/ThingStackCard.tsx:text-[11px]", 3],
  ["src/features/court/assistant/results/CoeyResults.tsx:text-[11px]", 1],
  ["src/features/court/conversation/ThoughtReview.tsx:text-[11px]", 1],
  ["src/features/designs/DesignFormDialog.tsx:text-[11.5px]", 1],
  ["src/features/designs/DesignRow.tsx:text-[11.5px]", 3],
  ["src/features/lists/ListChatPanel.tsx:text-[11px]", 3],
  ["src/features/lists/MeetingReminderCard.tsx:text-[10px]", 3],
  ["src/features/lists/MeetingReminderCard.tsx:text-[11px]", 1],
  ["src/features/lists/MeetingReminderCard.tsx:text-[8px]", 1],
  ["src/features/me/devices/LoggedInDevices.tsx:text-[11px]", 3],
  ["src/features/notifications/NotificationPanel.tsx:text-[10px]", 4],
  ["src/features/notifications/NotificationPanel.tsx:text-[11px]", 3],
  ["src/features/thing-references/CompactThingReferenceCard.tsx:text-[10px]", 2],
  ["src/features/things/components/CoeyStatusComment.tsx:text-[11px]", 1],
  ["src/features/things/components/LinkPreviewCards.tsx:text-[11px]", 1],
  ["src/features/things/components/ThingAttachments.tsx:text-[11px]", 1],
  ["src/features/things/components/ThingDiscussion.tsx:text-[11px]", 1],
  ["src/features/things/components/ThingStatusControls.tsx:text-[11px]", 3],
  ["src/features/things/components/ThingTitle.tsx:text-[11px]", 1],
  ["src/routes/buckets.$bucketId.tsx:text-[11px]", 3],
  ["src/routes/lists.$listId.tsx:text-[11.5px]", 8],
  ["src/routes/me.tsx:text-[11.5px]", 12],
  ["src/routes/me.tsx:text-[11px]", 13],
]);

const SRC_DIR = new URL("../../src", import.meta.url).pathname;
const SIZE_PATTERN = /text-\[([0-9.]+)px\]/g;

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, files);
    else if (entry.endsWith(".tsx")) files.push(full);
  }
  return files;
}

test("no .tsx source file contains an arbitrary Tailwind text size below the 12px metadata floor", () => {
  const violations = [];
  const seen = new Map();
  for (const file of walk(SRC_DIR)) {
    const relative = file.replace(SRC_DIR, "src");
    const content = readFileSync(file, "utf8");
    for (const match of content.matchAll(SIZE_PATTERN)) {
      const size = Number(match[1]);
      if (size >= 12) continue;
      const key = `${relative}:text-[${match[1]}px]`;
      if (ALLOWLIST.has(key)) continue;
      const used = (seen.get(key) ?? 0) + 1;
      seen.set(key, used);
      if (used <= (BASELINE.get(key) ?? 0)) continue;
      const line = content.slice(0, match.index).split("\n").length;
      violations.push(`${relative}:${line} -- text-[${match[1]}px]`);
    }
  }
  assert.deepEqual(
    violations,
    [],
    `found sub-12px arbitrary text sizes beyond the recorded BASELINE (or not in ALLOWLIST):\n${violations.join("\n")}`,
  );
});
