import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";
import { useInteractionBlocker } from "@/components/katalist/use-interaction-blocker";

/**
 * T03: MagicBox previously registered no interaction blocker at all --
 * unlike ThingDetailContent's own comment composer, a dirty (unsent)
 * capture in Magic Box, or a file still processing, could be silently
 * interrupted (e.g. by Morning Brief's auto-open) with no warning.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

mock.module("@/features/court/coey/use-coey-context", {
  namedExports: {
    useCoeyContext: () => ({ ready: false, error: null, viewer: null, candidates: [], calendar: { timezone: "Asia/Kolkata", workDays: [1, 2, 3, 4, 5, 6], workStart: 540, workEnd: 1110, offSaturdays: [], holidays: [], festivals: [], leave: [], homeStart: 420, homeEnd: 1320 }, holderCals: {}, dismissedCounts: {} }),
    recordDismissal: async () => {},
    calendarFromRow: () => null, // schedules.ts (read by the Court the composer now mounts) imports it; decision T-16
  },
});
mock.module("@/lib/authed-fetch", { namedExports: { authedFetch: async () => new Response("{}", { status: 503 }) } });
mock.module("@/features/context/use-app-context", {
  namedExports: { useAppContext: () => ({ context: "work" }) },
});
mock.module("@/features/people/use-assignable", {
  namedExports: { useAssignablePeople: () => [] },
});
mock.module("@/features/lists/use-lists", {
  namedExports: { useLists: () => ({ lists: [] }) },
});
mock.module("@/features/buckets/use-buckets", {
  namedExports: { useBuckets: () => ({ buckets: [] }) },
});
mock.module("@/lib/session-mode", {
  namedExports: { isPreviewMode: () => false, isPreviewSession: () => false },
});
mock.module("@/features/people/directory", {
  namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null },
});
mock.module("@/features/things/rpc", {
  namedExports: {
    rpcAddToBucket: async () => {},
    rpcCreateThing: async () => ({ id: "new-thing-1" }),
  },
});
mock.module("@/lib/file-utils", {
  namedExports: {
    getClipboardFiles: () => [],
    detectFileType: () => "other", // useCourt (mounted by the composer since B10.2) imports it; decision T-16
    processFileForUpload: () => new Promise(() => {}), // never resolves -- models a file still processing
    formatFileSize: () => "1 KB",
  },
});

mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ user: null, session: null, loading: false }), getStoredDemoSession: () => null } });

const { MagicBox } = await import("@/features/court/MagicBox");

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
}

function Probe({ onBlocked }) {
  const { isBlocked } = useInteractionBlocker();
  onBlocked(isBlocked);
  return null;
}

function Harness({ qc, onBlocked, desktop = false }) {
  return h(
    QueryClientProvider,
    { client: qc },
    h(InteractionBlockerProvider, null, h(Probe, { onBlocked }), h(MagicBox, { desktop })),
  );
}

test("T03: typing unsent text into Magic Box registers the interaction blocker, and clears once emptied", async () => {
  const qc = newClient();
  let blocked = false;
  const { container } = render(h(Harness, { qc, onBlocked: (v) => (blocked = v) }));
  assert.equal(blocked, false, "not blocked before any input");

  const input = container.querySelector('[aria-label="Magic Box"]');
  await act(async () => {
    fireEvent.change(input, { target: { value: "call the vet" } });
  });
  assert.equal(blocked, true, "unsent Magic Box text must block Morning Brief's auto-open");

  await act(async () => {
    fireEvent.change(input, { target: { value: "" } });
  });
  assert.equal(blocked, false, "clearing the text releases the blocker");

  cleanup();
  qc.clear();
});

test("T03: a file still processing (not yet attached) also registers the interaction blocker", async () => {
  const qc = newClient();
  let blocked = false;
  const { container } = render(h(Harness, { qc, onBlocked: (v) => (blocked = v) }));

  const fileInput = container.querySelector('input[type="file"]');
  assert.ok(fileInput, "Magic Box must have a file input");
  await act(async () => {
    fireEvent.change(fileInput, { target: { files: [new File(["x"], "photo.png", { type: "image/png" })] } });
  });
  assert.equal(blocked, true, "a file still processing must block Morning Brief's auto-open, even before it's attached");

  cleanup();
  qc.clear();
});


test("activation dims even an empty draft, and outside/Cmd+K dismissal preserves text", async () => {
  const qc = newClient();
  const { container } = render(h(Harness, { qc, onBlocked: () => {}, desktop: true }));
  const input = container.querySelector('[aria-label="Magic Box"]');
  const scene = container.querySelector('.magic-box-scene');
  const backdrop = container.querySelector('[data-testid="magic-box-backdrop"]');
  assert.equal(scene.dataset.active, "false");
  await act(async () => input.focus());
  assert.equal(scene.dataset.active, "true", "focus activates the backdrop before any text is entered");
  await act(async () => fireEvent.change(input, { target: { value: "keep this draft" } }));
  await act(async () => fireEvent.pointerDown(backdrop));
  assert.equal(scene.dataset.active, "false");
  assert.equal(input.value, "keep this draft");
  await act(async () => input.focus());
  assert.equal(scene.dataset.active, "true");
  await act(async () => fireEvent.keyDown(input, { key: "k", metaKey: true }));
  assert.equal(scene.dataset.active, "false");
  assert.equal(input.value, "keep this draft");
  assert.equal(container.querySelector('.magic-box-stage').dataset.raised, "false");
  const shortcut = container.querySelector('[aria-label^="Focus Magic Box"]');
  await act(async () => fireEvent.click(shortcut));
  assert.equal(container.querySelector('.magic-box-stage').dataset.raised, "true");
  await act(async () => fireEvent.click(shortcut));
  assert.equal(scene.dataset.active, "false");
  assert.equal(input.value, "keep this draft");
  cleanup();
  qc.clear();
});
