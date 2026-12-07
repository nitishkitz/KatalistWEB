import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const sourceFiles = (dir) =>
  readdirSync(new URL(`../../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(`${dir}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) ? [`${dir}/${e.name}`] : [],
  );

test("Lists keep Thing detail inline; Buckets open it in the Court detail dialog, never a legacy sheet", () => {
  const lists = read("src/routes/lists.$listId.tsx");
  const listThingsSection = read("src/features/lists/components/ListThingsSection.tsx");
  const buckets = read("src/routes/buckets.$bucketId.tsx");
  const courtDetailModal = read("src/features/court/CourtDetailModal.tsx");

  // T11-03 extracted the Things tab's presentation into ListThingsSection.tsx
  // (mutation/selection ownership stayed in the route); the route renders
  // that component, and the component itself is where ThingDetailContent
  // actually mounts inline (no sheet/drawer/modal wrapper anywhere).
  assert.match(lists, /<ListThingsSection/);
  assert.doesNotMatch(lists, /<ThingDetailSheet/);
  assert.match(listThingsSection, /<ThingDetailContent/);
  assert.doesNotMatch(listThingsSection, /<ThingDetailSheet/);

  // Buckets now open one Thing in the shared Court detail dialog at every width
  // (the earlier desktop workspace plus narrow-viewport sheet pair is gone).
  assert.match(buckets, /<CourtDetailModal/);
  assert.match(buckets, /isOpen=\{Boolean\(selectedThing\)\}/);
  assert.doesNotMatch(buckets, /<ThingDetailSheet/);
  assert.doesNotMatch(buckets, /<InlineThingDetailWorkspace/);
  // The dialog wraps the same shared detail content, not a separate legacy implementation.
  assert.match(courtDetailModal, /<ThingDetailContent/);
  assert.doesNotMatch(courtDetailModal, /ThingDetailSheet/);
});

test("route-level Thing detail never falls back to the legacy sheet", () => {
  // Home keeps the inline workspace; Nudges and Buckets use the shared Court detail dialog.
  const home = read("src/routes/index.tsx");
  assert.match(home, /InlineThingDetailWorkspace/, "src/routes/index.tsx should use the inline workspace");
  assert.doesNotMatch(home, /ThingDetailSheet/, "src/routes/index.tsx should not use the legacy sheet");

  for (const route of ["src/routes/nudges.tsx", "src/routes/buckets.$bucketId.tsx"]) {
    const source = read(route);
    assert.match(source, /<CourtDetailModal/, `${route} should open Thing detail in the Court detail dialog`);
    assert.doesNotMatch(source, /ThingDetailSheet/, `${route} should not use the legacy sheet`);
  }

  const lists = read("src/routes/lists.$listId.tsx");
  assert.doesNotMatch(lists, /ThingDetailSheet/);
  const listThingsSection = read("src/features/lists/components/ListThingsSection.tsx");
  assert.match(listThingsSection, /<ThingDetailContent/);
  assert.doesNotMatch(listThingsSection, /ThingDetailSheet/);

  // No screen anywhere mounts the legacy sheet; only its own definition may name it.
  const users = sourceFiles("src").filter((file) => !file.endsWith("/ThingDetailSheet.tsx") && /ThingDetailSheet/.test(read(file)));
  assert.deepEqual(users, [], "nothing should import or render the legacy ThingDetailSheet");
});

test("WITH OTHERS keeps its existing groups and opens detail inside its own section", () => {
  const court = read("src/features/court/CourtDesktop.tsx");

  assert.match(court, /Waiting for Catch/);
  assert.match(court, /Moving/);
  assert.match(court, /Needs Attention/);
  assert.match(court, /theirSelectedId/);
  assert.match(court, /InlineThingDetailWorkspace/);
});

test("inline detail does not use a sheet, drawer, overlay, or transformed container", () => {
  const workspace = read("src/features/things/InlineThingDetailWorkspace.tsx");

  assert.doesNotMatch(workspace, /ThingDetailSheet|SheetContent|Drawer|Overlay/);
  assert.doesNotMatch(workspace, /rotate-|skew-|perspective/);
  assert.match(workspace, /ThingDetailContent/);
  assert.match(workspace, /aria-label="Inline Thing details"/);
});

test("Court stack card and lane implementations remain independent", () => {
  const lane = read("src/features/court/CourtLaneStack.tsx");
  const card = read("src/features/court/ThingStackCard.tsx");

  assert.doesNotMatch(lane, /InlineThingDetailWorkspace/);
  assert.doesNotMatch(card, /InlineThingDetailWorkspace/);
});

test("shared detail content is compact and omits redundant standalone and importance labels", () => {
  const detail = read("src/features/things/ThingDetailContent.tsx");
  // T09 item 5 moved the default variant's People and Acknowledgement &
  // Status sections (data-detail-region="people"/"controls") out of
  // ThingDetailContent.tsx into the shared ThingStatusControls component;
  // data-detail-region="metadata" (Due Date/Source) has no court-variant
  // equivalent and stayed inline in ThingDetailContent.tsx.
  const statusControls = read("src/features/things/components/ThingStatusControls.tsx");
  const combined = `${detail}\n${statusControls}`;

  assert.match(statusControls, /data-detail-region="people"/);
  assert.match(statusControls, /data-detail-region="controls"/);
  assert.match(detail, /data-detail-region="metadata"/);
  assert.doesNotMatch(combined, /thing\.listName \?\? "Standalone"/);
  assert.doesNotMatch(combined, /importanceDisplay|importanceTone/);
});
