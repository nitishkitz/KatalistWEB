import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h, useEffect } from "react";
import { act } from "react";
import { render, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";
import { useBlockWhile } from "@/components/katalist/use-interaction-blocker";

// Catalogue 04 · QUIET-009 and QUIET-010. Same harness as
// use-morning-brief.test.mjs, but the Supabase client behind the real
// use-coey-presence hook is a fake whose profiles read the test controls.
/**
 * F01/F04 (copied harness): use-morning-brief.ts wires the schedule model, the receipt
 * adapter, Catch Up's moments, and the interaction blocker into one
 * open/dismiss/reopen contract. Every heavy dependency is mocked at its
 * own module boundary; morning-brief-schedule.ts and
 * InteractionBlockerProvider are used for real (both already have their
 * own dedicated test files proving their own contracts in isolation).
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// use-morning-brief.ts reads the real wall clock (`new Date()`) to decide
// whether it's past the morning threshold in the mocked profile timezone
// (America/New_York). Pinning Date to a fixed instant well past 7am ET
// makes every test deterministic regardless of what time it actually is
// when this suite runs (it was previously wall-clock-dependent and failed
// whenever run before ~7am ET). Only Date is faked -- setTimeout below
// still uses real timers.
mock.timers.enable({ apis: ["Date"], now: new Date("2026-06-15T15:00:00Z").getTime() });

let testSession = { user: { id: "profile-1" }, session: { user: { id: "profile-1", app_metadata: {} } } };
let testPreview = false;
let catchupCount = 1;
let catchupLoading = false;
let catchupError = null;
let profileTimezone = "America/New_York";
let profileLoading = false;
let flagEnabled = false;
let testContext = "work";

mock.module("@/hooks/useSession", { namedExports: { useSession: () => testSession } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => testPreview } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: testContext }) } });
mock.module("@/features/me/use-profile", {
  namedExports: {
    useProfile: () => ({
      data: { timezone: profileTimezone },
      isLoading: profileLoading,
      // T10-03: use-morning-brief.ts now classifies profile readiness from
      // `isPending`/`isError` explicitly (see ProfileReadiness), not just
      // `isLoading` -- the mock mirrors react-query v5's real contract so
      // the hook under test exercises its actual classification logic.
      isPending: profileLoading,
      isError: false,
    }),
  },
});
mock.module("@/features/demo/identities", { namedExports: { currentDemoActorId: () => "demo-actor-1" } });
mock.module("@/features/catchup/use-catchup", {
  namedExports: {
    useCatchup: () => ({
      moments: [],
      count: catchupCount,
      isLoading: catchupLoading,
      error: catchupError,
      surfaceMoment: () => {},
      refresh: () => {},
    }),
  },
});
mock.module("@/features/catchup/morning-brief-flag", {
  namedExports: { morningBriefAutoOpenEnabled: () => flagEnabled },
});

let claimCalls = [];
let claimResult = { claimed: true, localDate: "2026-06-15", timezone: "America/New_York", presentedAt: "x" };
let dismissCalls = [];
// F-03: a controllable gate so a test can hold the claim's own promise
// open, change something (context, a blocker, tab visibility, moments)
// while it's still pending, THEN let it resolve -- proving the
// continuation rechecks fresh state instead of trusting what was true
// when it was first called.
let claimGate = null;
let claimRejection = null;
// T10-03: use-morning-brief.ts now recognizes a premature-claim rejection
// via `instanceof MorningBriefClaimRejected` with `reason === "before-threshold"`
// (the T10-02 adapter's own normalized error type), not by pattern-matching
// a raw Error's message -- this mock class mirrors that real contract.
class MorningBriefClaimRejected extends Error {
  constructor(reason, message) {
    super(message);
    this.name = "MorningBriefClaimRejected";
    this.reason = reason;
  }
}
mock.module("@/features/catchup/morning-brief-receipts", {
  namedExports: {
    MorningBriefClaimRejected,
    claimMorningBriefLive: async (context, tz) => {
      claimCalls.push({ context, tz });
      if (claimGate) await claimGate;
      if (claimRejection) {
        const err = claimRejection;
        claimRejection = null; // only the next call rejects, matching a one-off premature attempt
        throw err;
      }
      return claimResult;
    },
    claimMorningBriefPreview: async (actorId, context, dateKey, tz) => {
      claimCalls.push({ actorId, context, dateKey, tz });
      return claimResult;
    },
    dismissMorningBriefLive: async (context, tz) => {
      dismissCalls.push({ context, tz });
    },
    dismissMorningBriefPreview: (actorId, context, dateKey) => {
      dismissCalls.push({ actorId, context, dateKey });
    },
  },
});

let presenceValue = "quiet";
let presenceGate = null;
let presenceReads = 0;
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: () => {
        const q = { select: () => q, eq: () => q, update: () => q, maybeSingle: async () => { presenceReads += 1; if (presenceGate) await presenceGate; return { data: { coey_presence: presenceValue }, error: null }; } };
        return q;
      },
    },
  },
});

const { useMorningBrief } = await import("@/features/catchup/use-morning-brief");

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
}

function Probe({ onValue }) {
  const value = useMorningBrief();
  useEffect(() => {
    onValue(value);
  });
  return null;
}

function Blocker({ blocked }) {
  useBlockWhile(blocked, "active-call");
  return null;
}

function resetShared() {
  testSession = { user: { id: "profile-1" }, session: { user: { id: "profile-1", app_metadata: {} } } };
  testPreview = false;
  catchupCount = 1;
  catchupLoading = false;
  catchupError = null;
  profileTimezone = "America/New_York";
  profileLoading = false;
  flagEnabled = false;
  testContext = "work";
  claimCalls = [];
  dismissCalls = [];
  claimResult = { claimed: true, localDate: "2026-06-15", timezone: "America/New_York", presentedAt: "x" };
  claimGate = null;
  claimRejection = null;
}


function mount(preloaded) {
  const qc = newClient();
  // QUIET-009 models a presence value that has already loaded.
  if (preloaded) qc.setQueryData(["coey", "presence", "profile-1"], preloaded);
  const state = { latest: null };
  render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(Probe, { onValue: (v) => (state.latest = v) }))));
  return { qc, state };
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
async function withMounted(preloaded, body) {
  let mounted;
  await act(async () => { mounted = mount(preloaded); });
  try { await body(mounted); } finally { cleanup(); mounted.qc.clear(); }
}

test("QUIET-009: with Coey presence Quiet (loaded), Morning Brief never auto-opens, but manual Review still opens it", async () => {
  resetShared();
  flagEnabled = true;
  presenceValue = "quiet";
  presenceGate = null;
  await withMounted("quiet", async (m) => {
    await settle();
    await settle();
    assert.equal(m.state.latest.open, false, "a Quiet user saw the brief open by itself");
    assert.equal(claimCalls.length, 0, "a claim was attempted for a Quiet user");
    await act(async () => { m.state.latest.reopen(); });
    await settle();
    assert.equal(m.state.latest.open, true, "manual Review opens the brief");
  });
});

test("QUIET-009: Light and Full presence auto-open as usual", async () => {
  for (const value of ["light", "full"]) {
    resetShared();
    flagEnabled = true;
    presenceValue = value;
    presenceGate = null;
    await withMounted(value, async (m) => {
      await settle();
      await settle();
      assert.equal(m.state.latest.open, true, `${value} presence opens`);
    });
  }
});

test("QUIET-010: while a Quiet user's presence is still loading at 07:00, the brief does not auto-open", async () => {
  resetShared();
  flagEnabled = true;
  presenceValue = "quiet";
  let release;
  presenceGate = new Promise((r) => (release = r));
  await withMounted(null, async (m) => {
    await settle();
    const openedWhileLoading = m.state.latest.open;
    const claimedWhileLoading = claimCalls.length;
    await act(async () => { release(); });
    await settle();
    presenceGate = null;
    assert.equal(claimedWhileLoading, 0, "the brief was claimed before presence was known");
    assert.equal(openedWhileLoading, false, "the brief auto-opened before presence was known");
    assert.equal(m.state.latest.open, false);
  });
});
