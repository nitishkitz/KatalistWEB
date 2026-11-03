import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sheet = readFileSync(
  new URL("../src/features/things/ThingDetailSheet.tsx", import.meta.url),
  "utf8",
);
const content = readFileSync(
  new URL("../src/features/things/ThingDetailContent.tsx", import.meta.url),
  "utf8",
);
const identityHeader = readFileSync(
  new URL("../src/features/things/components/ThingIdentityHeader.tsx", import.meta.url),
  "utf8",
);
const stackGesture = readFileSync(
  new URL("../src/features/court/use-stack-gesture.ts", import.meta.url),
  "utf8",
);
const stackCard = readFileSync(
  new URL("../src/features/court/ThingStackCard.tsx", import.meta.url),
  "utf8",
);
const laneStack = readFileSync(
  new URL("../src/features/court/CourtLaneStack.tsx", import.meta.url),
  "utf8",
);
const thingNavigator = readFileSync(
  new URL("../src/features/court/ThingNavigator.tsx", import.meta.url),
  "utf8",
);
const focusView = readFileSync(
  new URL("../src/features/court/CourtFocusView.tsx", import.meta.url),
  "utf8",
);
const detailModal = readFileSync(
  new URL("../src/features/court/CourtDetailModal.tsx", import.meta.url),
  "utf8",
);
const courtDesktop = readFileSync(
  new URL("../src/features/court/CourtDesktop.tsx", import.meta.url),
  "utf8",
);
const courtRoute = readFileSync(new URL("../src/routes/index.tsx", import.meta.url), "utf8");
const packageJson = readFileSync(new URL("../package.json", import.meta.url), "utf8");

test("E02: both ThingDetailContent variants render the shared ThingViewOnlyBanner, not their own duplicated markup", () => {
  // The one block confirmed byte-identical between variant="court" and
  // the default variant before extraction -- everywhere else the two
  // render genuinely different UIs (different layouts, different
  // Comments/Activity implementations), so this is deliberately the only
  // section pulled out in this pass; see KATALIST_D_TO_H_PROGRESS.md.
  //
  // T09 item 5 moved both variants' title/subtitle/banner block out of
  // ThingDetailContent.tsx into the shared ThingIdentityHeader component,
  // which is where the two <ThingViewOnlyBanner /> call sites (one per
  // variant branch) now live -- ThingDetailContent.tsx itself only
  // renders <ThingIdentityHeader variant="..." .../> once per branch.
  const occurrences = [...identityHeader.matchAll(/<ThingViewOnlyBanner\s*\/>/g)];
  assert.equal(occurrences.length, 2, "one per variant branch");
  assert.doesNotMatch(identityHeader, /View only mode · You can view details and post comments\./);
  assert.equal((content.match(/<ThingIdentityHeader\b/g) ?? []).length, 2, "one per variant branch");
  assert.equal(content.includes("ThingViewOnlyBanner"), false);
});

test("Thing detail sheet delegates to one shared content implementation", () => {
  assert.match(sheet, /<ThingDetailContent/);
  assert.match(sheet, /initialThing=\{thing\}/);
  assert.equal(sheet.includes("rpcSortThing"), false);
  assert.match(content, /await rpcSortThing\(thing\.id\)/);
  assert.match(content, /await rpcCancelThing\(thing\.id\)/);
  assert.match(content, /await rpcShred\(thing\.id\)/);
});

test("Thing detail Sheet retains an accessible dialog name without a Sheet dependency in shared content", () => {
  assert.match(sheet, /<SheetContent[\s\S]*aria-label="Thing details"/);
  assert.equal(content.includes("SheetContent"), false);
  assert.equal(content.includes("SheetTitle"), false);
});

test("Court stack gestures use native pointer and wheel intent handling without a gesture dependency", () => {
  assert.match(stackGesture, /setPointerCapture\(event\.pointerId\)/);
  assert.match(stackGesture, /lockGestureAxis/);
  assert.match(stackGesture, /resistedDragOffset/);
  assert.match(stackGesture, /resolveHorizontalAction/);
  assert.match(stackGesture, /wheelDeltaRef/);
  assert.match(stackGesture, /lastWheelTimeRef/);
  assert.match(stackGesture, /WHEEL_COOLDOWN_MS = 260/);
  assert.match(stackGesture, /event\.preventDefault\(\)/);
  // D02 extracted the reduced-motion check (previously its own inline
  // matchMedia read here) into the shared use-motion-preference.ts
  // contract, so the real assertion is now "this file defers to that
  // shared hook", not the literal media-query string.
  assert.match(stackGesture, /useMotionPreference\(\)/);
  assert.doesNotMatch(packageJson, /framer-motion|@use-gesture|react-swipeable/i);
});

test("Court lane stacks render one active Thing over a capped, hidden decorative deck", () => {
  assert.match(laneStack, /<ThingStackCard[\s\S]*thing=\{activeThing\}/);
  // Cap intentionally raised from 2 to 6 for a deeper stack illusion.
  assert.match(laneStack, /Math\.min\(6, Math\.max\(0, things\.length - 1\)\)/);
  assert.match(laneStack, /aria-hidden="true"/);
  assert.match(laneStack, /depth \* -(5|6)/);
  assert.match(laneStack, /motion-reduce:!transform-none/);
  assert.doesNotMatch(laneStack, /\{renderIndex \+ 1\} \/ \{things\.length\}/);
});

test("lower Court cards open their Thing dialog without promoting the card to the top", () => {
  assert.match(laneStack, /onOpen=\{\(origin\) => onOpen\(depthThing, origin\)\}/);
  assert.match(laneStack, /aria-label=\{`Open \$\{thing\.title\}`\}/);
  assert.doesNotMatch(laneStack, /onOpen=\{\(\) => navigateToIndex\(targetIndex\)\}/);
  assert.doesNotMatch(laneStack, /const navigateToIndex =/);
});

const laneMoveHook = readFileSync(new URL("../src/features/court/coey/use-coey-lane-move.tsx", import.meta.url), "utf8");
const runThingActionSrc = readFileSync(new URL("../src/features/things/run-thing-action.ts", import.meta.url), "utf8");

test("Court stack actions are capability-gated and route to canonical RPCs", () => {
  assert.match(laneStack, /getThingCapabilities\(activeThing, myActorId\)/);
  // The old (non-timed) "pace = later" RPC path lives in the lane's
  // swipe-gesture handler (runAction) only, with no button equivalent --
  // swipe-left itself no longer reaches that path at all (superseded by
  // the timed Snooze picker below; see the T09 snooze-button test for its
  // own button/keyboard equivalent). Catch and Sort each have their own
  // capability-gated button on the card itself (E01: Sort's button is new
  // -- it used to be swipe-right/Thing-detail-only) that calls the same
  // onAction() the gesture handler already dispatches to, not a second RPC
  // path.
  assert.match(stackCard, /capabilities\.canCatch && \(/);
  assert.match(stackCard, />\s*Catch\s*</);
  assert.match(stackCard, /capabilities\.canSort && \(/);
  assert.match(stackCard, />\s*Mark Sorted\s*</);
  assert.doesNotMatch(stackCard, />\s*Later\s*</);
  assert.match(laneStack, /actionCapabilities\.canMoveLater/);
  assert.match(laneStack, /capabilities\.canSort/);
  assert.match(laneStack, /await rpcCatchAndStart\(activeThing\.id\)/);
  // "Later" is now a private placement in the holder's own Court (personal Court lane); it no longer calls the
  // shared personal-pace RPC. It stays capability-gated and goes through one hook, one action kind, one RPC.
  assert.match(laneStack, /if \(action === "later" && !actionCapabilities\.canMoveLater\) return;/);
  assert.match(laneStack, /coeyMove\.move\(activeThing, "later"\)/);
  assert.doesNotMatch(laneStack, /rpcSetPersonalPace/);
  assert.match(laneMoveHook, /getThingCapabilities\(thing, myActorId\)\.canSetCourtLane/);
  assert.match(laneMoveHook, /kind: "set_court_lane"/);
  assert.match(runThingActionSrc, /case "set_court_lane":\s*await rpcSetMyCourtLane\(request\.thingId, request\.lane\)/);
  assert.match(laneStack, /await rpcSortThing\(target\.id\)/);
});

test("Court stacks never use Doorman snooze and LATER cannot move farther left", () => {
  assert.doesNotMatch(`${stackCard}\n${laneStack}`, /snooze_breakthrough|snoozed_until/);
  // Moving to Later needs the court-lane capability, and a card already in Later cannot move any further left.
  assert.match(laneStack, /canMoveLater: capabilities\.canSetCourtLane && lane !== "later"/);
});

test("T09: the timed-Snooze menu (swipe-left) has a button/keyboard equivalent, not swipe-only", () => {
  // The card's Snooze button opens the exact same menu the swipe gesture
  // does (CourtLaneStack's snoozeOpen/runSnooze) -- not a second path.
  assert.match(stackCard, /onSnooze\?:\s*\(\)\s*=>\s*void/);
  assert.match(stackCard, /onSnooze && \(/);
  assert.match(stackCard, />\s*Snooze\s*</);
  assert.match(laneStack, /onSnooze=\{\(\) => setSnoozeOpen\(true\)\}/);
});

test("Court focus navigator selects stable Thing identities with accessible buttons", () => {
  assert.match(thingNavigator, /key=\{thing\.id\}/);
  assert.match(thingNavigator, /selectedThingId === thing\.id/);
  assert.match(thingNavigator, /<button[\s\S]*aria-current=\{selected\}/);
  assert.match(thingNavigator, /onSelect\(thing\.id\)/);
});

test("Court focus is inline detail with two contextual compact lanes", () => {
  assert.match(focusView, /<ThingDetailContent/);
  assert.doesNotMatch(focusView, /ThingDetailSheet/);
  assert.match(focusView, /focusColumns\(selection\)/);
  assert.match(focusView, /<CourtCompactLane/);
  assert.doesNotMatch(focusView, /writing-mode:vertical-rl/);
});

test("Court focus has a real close control and identity-keyed restrained detail transition", () => {
  assert.match(focusView, /<button[\s\S]*onClick=\{onClose\}/);
  assert.match(focusView, /aria-label="Back to Court stacks"/);
  assert.match(focusView, /key=\{`detail-\$\{column\.thingId\}`\}/);
  assert.match(focusView, /duration-\[240ms\]/);
  assert.match(focusView, /motion-reduce:transition-none/);
});

test("D03: CourtDetailModal and CourtFocusView only consume Escape if no nested overlay already did", () => {
  // A window-level Escape listener that doesn't check defaultPrevented
  // would also close the outer view in the same keystroke a nested Radix
  // layer (a popover, a confirm dialog, a file preview) just used to
  // dismiss itself with -- Radix's DismissableLayer attaches its own
  // listener at capture:true and calls preventDefault() once it commits
  // to closing, so checking !e.defaultPrevented here is what makes "only
  // the topmost overlay closes" actually hold for these two custom,
  // non-Radix overlays. (InlineThingDetailWorkspace already had this
  // check; these two didn't.)
  // CourtDetailModal is now a Radix Dialog: Radix's layered dismissal already closes only the topmost layer, so the
  // modal must rely on it (onOpenChange) and must NOT add its own window Escape listener that could close it in the
  // same keystroke as a nested overlay.
  assert.match(detailModal, /DialogPrimitive\.Root open=\{isOpen\} onOpenChange=\{\(open\) => \{ if \(!open\) onClose\(\); \}\}/);
  assert.doesNotMatch(detailModal, /addEventListener\(["']keydown["']/);
  assert.match(focusView, /e\.key === "Escape" && !e\.defaultPrevented/);
  assert.match(focusView, /e\.preventDefault\(\);\s*onClose\(\)/);
});

test("Court desktop switches only the three personal lanes between stacks and inline focus", () => {
  assert.match(courtDesktop, /<CourtWorkspace/);
  assert.match(courtDesktop, /import type \{ CourtFocusSelection \}/);
  assert.match(courtDesktop, /useState<CourtFocusSelection \| null>/);
  assert.match(courtDesktop, /setFocusSelection\(\{ lane, thingId: thing\.id \}\)/);
  assert.doesNotMatch(courtDesktop, /focusIndex:\s*number/);
});

test("F04/T10-mobile-entry: Court desktop's Morning Brief is owned by useMorningBrief(), lifted to the shared CourtPage ancestor so mobile can share the same instance", () => {
  // useMorningBrief() itself now lives in the shared ancestor (CourtPage,
  // src/routes/index.tsx) rather than inside CourtDesktop, so there is
  // structurally exactly one instance regardless of which breakpoint
  // branch (desktop or mobile) is visually showing -- see the DOM-level
  // mount-count test in court-mobile-morning-brief.test.mjs for the actual
  // proof of that claim, not just this source-shape check.
  assert.match(courtRoute, /useMorningBrief\(\)/);
  assert.match(courtDesktop, /morningBrief: UseMorningBrief/);
  // The "Review" entry point (the Catch Up banner) moved up with the hook into the shared route; it still reopens the
  // same single instance.
  assert.match(courtRoute, /onReview=\{morningBrief\.reopen\}/);
  assert.match(courtDesktop, /onClose=\{morningBrief\.dismiss\}/);
  assert.match(courtDesktop, /open=\{morningBrief\.open\}/);
  // The old local boolean this replaced -- confirms the swap actually
  // happened, not just that the new hook is merely ALSO present.
  assert.doesNotMatch(courtDesktop, /catchUpOpen/);
});

test("Court desktop retains Magic Box, controls, quick filters, and With Others", () => {
  assert.match(courtDesktop, /<MagicBox\s*\n\s*desktop/);
  for (const label of ["All", "Due", "Waiting", "In Progress"]) {
    assert.ok(courtDesktop.includes(`"${label}"`), `missing ${label} quick filter`);
  }
  assert.match(courtDesktop, /aria-label="Search Court"/);
  assert.match(courtDesktop, /Sort within each lane/);
  assert.match(courtDesktop, /Clear detailed filters/);
  assert.match(courtDesktop, /WITH OTHERS/);
  assert.match(courtDesktop, /setTheirSelectedId\(selectedThing\.id\)/);
});

test("E01: With Others sits behind a named lg-only toggle, and is always visible at xl", () => {
  // 1024-1279px (Tailwind lg but not xl): three lanes plus a permanently
  // visible sidebar left each lane too narrow to be readable there --
  // the toggle exists only in that band (hidden lg:inline-flex xl:hidden),
  // and the sidebar wrapper is CSS-hidden unless toggled open UNLESS xl
  // is reached, at which point xl:block makes it always visible again
  // regardless of the toggle's state.
  assert.match(courtDesktop, /hidden lg:inline-flex xl:hidden[\s\S]{0,400}With Others/);
  assert.match(courtDesktop, /withOthersOpenNarrow \? "block" : "hidden", "xl:block"/);
  assert.match(courtDesktop, /setWithOthersOpenNarrow/);
});

test("Court route provides actor identity while retaining the existing inline selection flow", () => {
  assert.match(courtRoute, /myActorId,[\s\S]*= useCourt\(\)/);
  assert.match(courtRoute, /<CourtDesktop[\s\S]*myActorId=\{myActorId\}/);
  assert.match(courtRoute, /<InlineThingDetailWorkspace/);
  assert.doesNotMatch(courtDesktop, /navigate\(|useNavigate|Link to=/);
});
