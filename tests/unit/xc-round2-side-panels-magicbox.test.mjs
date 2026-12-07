import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h, act } from "react";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 07 XC-DLG-004, the Magic Box assistant panel (MagicBox.tsx): once
 * a question opens Coey's answer panel, Escape closes it and the page is not
 * trapped. The real MagicBox renders with the same seams as
 * magic-box-coey-flow.test.mjs (interpretation endpoint answered in-process,
 * no network). The answer body (MagicBoxAssistant) is a stand-in section with
 * the same onClose wiring; the real MagicBoxAssistant.tsx has no Escape
 * handling of its own (no "Escape" anywhere in that file), so closing on
 * Escape is the host's job.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.Node ??= window.Node;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
afterEach(() => cleanup());

const calendar = { timezone: "Asia/Kolkata", workDays: [1, 2, 3, 4, 5, 6], workStart: 540, workEnd: 1110, offSaturdays: [], holidays: [], festivals: [], leave: [], homeStart: 420, homeEnd: 1320 };
const candidates = [{ profileId: "priya", actorId: "a-priya", name: "Priya Shah", connected: true }];
const session = { session: null, user: { id: "viewer" }, loading: false };
mock.module("@/hooks/useSession", { namedExports: { useSession: () => session, getStoredDemoSession: () => null, signInAsDemo() {}, signOutAll: async () => {}, DEMO_PERSONAS: [] } });
const appContext = { context: "work", setContext: async () => {} };
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => appContext } });
const listsResult = { lists: [] };
const bucketsResult = { buckets: [] };
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => listsResult } });
mock.module("@/features/buckets/use-buckets", { namedExports: { useBuckets: () => bucketsResult } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false } });
const coeyContext = { ready: true, error: null, viewer: { profileId: "me", actorId: "a-me", name: "Deva Rao" }, candidates, calendar, holderCals: {}, dismissedCounts: {} };
mock.module("@/features/court/coey/use-coey-context", { namedExports: { useCoeyContext: () => coeyContext, recordDismissal: async () => {}, calendarFromRow: () => null } }); // calendarFromRow: imported by the Court the composer now mounts (T-16)
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: { rpc: async () => ({ data: null, error: null }), auth: { getSession: async () => ({ data: { session: null } }) } } },
});
mock.module("@/features/things/rpc", { namedExports: { rpcCreateThing: async () => ({ id: "x" }), rpcAddToBucket: async () => {}, isUuid: () => true } });
mock.module("@/features/thing-references/rpc", { namedExports: { rpcAddThingReferences: async () => {} } });
mock.module("@/features/court/MagicBoxAssistant", {
  namedExports: {
    MagicBoxAssistant: function StandInAssistant({ question, onClose }) {
      return h("section", { "aria-label": "Magic Box assistant" }, h("p", null, question), h("button", { type: "button", onClick: onClose }, "New discussion"));
    },
  },
});
const QUESTION = "Whos on stale other than me";
const reading = { kind: "question", action: "", participants: [], assign_shape: "none", action_time: null, event_time: null, recurrence: null, pace: null, pace_phrase: null, activity_type: null, mode: "work", waits_on: null, tone_harsh: false, addresses_group: false, question: { about_person: null, exclude_self: true, state: "stale", window: "any" }, confidence: 0.9 };
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (_url, init) => {
      const body = JSON.parse(init.body);
      return new Response(JSON.stringify({ ok: true, schema_version: body.schema_version, request_id: body.request_id, draft_revision: body.draft_revision, latency_ms: 300, interpretation: { forwarded: false, gibberish: false, things: [reading] } }), { status: 200 });
    },
  },
});

const { checkSidePanel } = await import("../support/xc-dialog-a11y.mjs");
const { MagicBox } = await import("@/features/court/MagicBox");
const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

test("XC-DLG-004: Magic Box assistant panel (MagicBox.tsx) closes with Escape and does not trap the page", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  const failures = await checkSidePanel({
    mount: () => h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(MagicBox, {}))),
    open: async () => {
      const box = screen.getByLabelText("Magic Box");
      await act(async () => { fireEvent.change(box, { target: { value: QUESTION } }); });
      await wait(520);
      await act(async () => { fireEvent.keyDown(screen.getByLabelText("Magic Box"), { key: "Enter" }); });
      await wait(520);
    },
    getPanel: () => screen.queryByRole("region", { name: "Magic Box assistant" }),
    closeControl: () => screen.queryByRole("button", { name: "New discussion" }),
  });
  assert.deepEqual(failures, [], `Magic Box assistant:\n  ${failures.join("\n  ")}`);
  qc.clear();
});
