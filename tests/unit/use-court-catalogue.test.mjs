import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 02 (Court and Things), web data-layer rows of the Court hook:
 * COURT-016 (web), COURT-021, COURT-050, SNOOZE-007 (web), SNOOZE-013.
 *
 * Runs the real useCourt and the real personal-snooze lens. Only the
 * Supabase client (snooze and shred reads), fetchCourt, the session and the
 * app context are mocked.
 */

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let snoozeResponse = () => ({ data: [], error: null });
let snoozeReads = 0;
function thenable(produce) {
  return {
    then(resolve, reject) {
      return Promise.resolve().then(produce).then(resolve, reject);
    },
  };
}
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => {
        const node = {
          select: () => node,
          gt: () =>
            thenable(() => {
              snoozeReads += 1;
              return snoozeResponse();
            }),
          not: () => thenable(() => ({ data: [], error: null })),
        };
        assert.ok(["thing_snooze", "profile_object_state"].includes(table), `unexpected table ${table}`);
        return node;
      },
    },
  },
});

let courtImpl = async () => ({ things: [], myActorId: ME });
let courtCalls = 0;
mock.module("@/features/court/fetch-court", {
  namedExports: {
    fetchCourt: async (...args) => {
      courtCalls += 1;
      return courtImpl(...args);
    },
  },
});

const SESSION = { access_token: "token", user: { id: "profile-me", app_metadata: { provider: "phone" } } };
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => ({ session: SESSION, user: SESSION.user, loading: false }),
    getStoredDemoSession: () => null,
    DEMO_PERSONAS: [],
    signInAsDemo: () => {},
    signOutAll: async () => {},
  },
});

mock.module("@/features/context/use-app-context", {
  namedExports: {
    useAppContext: () => ({ context: "work", setContext: () => {} }),
  },
});

const ME = "actor-me";
const { useCourt } = await import("@/features/court/use-court");

function person(id, name) {
  return { id, name, initials: name.slice(0, 2).toUpperCase(), avatarUrl: null };
}

function makeThing(id, title, overrides = {}) {
  return {
    id,
    title,
    owner: person("actor-owner", "Olivia Owner"),
    creator: person("actor-owner", "Olivia Owner"),
    assignee: person(ME, "Maya Me"),
    acknowledgement: "caught",
    workStatus: "under_progress",
    ownerImportance: "now",
    personalPace: "now",
    dueAt: null,
    files: [],
    commentCount: 0,
    unreadCommentCount: 0,
    updatedAt: "2026-12-01T10:00:00.000Z",
    createdAt: "2026-12-01T09:00:00.000Z",
    ...overrides,
  };
}

function renderCourt() {
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const wrapper = ({ children }) => h(QueryClientProvider, { client: qc }, children);
  const hook = renderHook(() => useCourt(), { wrapper });
  return { ...hook, qc };
}

const ids = (things) => things.map((t) => t.id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  snoozeResponse = () => ({ data: [], error: null });
  snoozeReads = 0;
  courtCalls = 0;
  courtImpl = async () => ({ things: [], myActorId: ME });
});

afterEach(() => cleanup());

// ─── SNOOZE-007 (web) ────────────────────────────────────────────────────

test("SNOOZE-007: a snoozed Thing is hidden while its snooze runs (control)", async () => {
  const thing = makeThing("thing-s", "Review the contract");
  courtImpl = async () => ({ things: [thing], myActorId: ME });
  const until = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  snoozeResponse = () => ({ data: [{ thing_id: "thing-s", snoozed_until: until }], error: null });
  const { result } = renderCourt();

  await waitFor(() => assert.equal(result.current.hasFetchedOnce, true));
  await waitFor(() => assert.ok(snoozeReads >= 1));
  assert.deepEqual(ids(result.current.now), []);
});

test("SNOOZE-007: when the snooze time passes while Court is open, the Thing returns without a manual reload", async () => {
  const thing = makeThing("thing-s", "Review the contract");
  courtImpl = async () => ({ things: [thing], myActorId: ME });
  const until = new Date(Date.now() + 700).toISOString();
  snoozeResponse = () => ({ data: [{ thing_id: "thing-s", snoozed_until: until }], error: null });
  const { result } = renderCourt();

  await waitFor(() => assert.equal(result.current.hasFetchedOnce, true));
  await waitFor(() => assert.ok(snoozeReads >= 1));
  assert.deepEqual(ids(result.current.now), [], "hidden while snoozed");

  // Wait past the wake time (plus a generous margin); no refetch is forced.
  await act(async () => sleep(2_500));
  assert.deepEqual(ids(result.current.now), ["thing-s"], "the Thing must come back once its snooze has ended");
});

// ─── SNOOZE-013 ──────────────────────────────────────────────────────────

test("SNOOZE-013: a snooze list refetch failure keeps already-snoozed Things hidden", async () => {
  const thing = makeThing("thing-s", "Review the contract");
  courtImpl = async () => ({ things: [thing], myActorId: ME });
  const until = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  snoozeResponse = () => ({ data: [{ thing_id: "thing-s", snoozed_until: until }], error: null });
  const { result, qc } = renderCourt();
  await waitFor(() => assert.ok(snoozeReads >= 1));
  await waitFor(() => assert.equal(result.current.hasFetchedOnce, true));

  snoozeResponse = () => ({ data: null, error: { message: "network down" } });
  await act(async () => {
    await qc.invalidateQueries({ queryKey: ["snoozed"] }).catch(() => {});
  });
  await act(async () => sleep(50));

  assert.deepEqual(ids(result.current.now), [], "a failed refresh must not unhide the Thing");
});

test("SNOOZE-013: when the snooze list cannot be read, a Thing snoozed on the server is not shown as active", async () => {
  const thing = makeThing("thing-s", "Review the contract");
  courtImpl = async () => ({ things: [thing], myActorId: ME });
  snoozeResponse = () => ({ data: null, error: { message: "network down" } });
  const { result } = renderCourt();

  await waitFor(() => assert.equal(result.current.hasFetchedOnce, true));
  // personal-snooze's query uses the app default retry policy; give it time
  // to settle into its error state.
  await act(async () => sleep(4_000));
  assert.ok(snoozeReads >= 1, "the snooze list was read");
  assert.deepEqual(
    ids(result.current.now),
    [],
    "the Court must not fail open and show snoozed Things as if nothing were snoozed",
  );
});

// ─── COURT-016 / COURT-050 (web hook layer) ──────────────────────────────

test("COURT-016: a failed background refetch keeps the loaded Things and reports refreshError, not error", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  courtImpl = async () => ({ things: [thing], myActorId: ME });
  const { result } = renderCourt();
  await waitFor(() => assert.deepEqual(ids(result.current.now), ["thing-a"]));

  courtImpl = async () => {
    const error = new Error("Internal server error");
    error.status = 500;
    throw error;
  };
  await act(async () => {
    await result.current.refetch();
  });
  await waitFor(() => assert.ok(result.current.refreshError), { timeout: 10_000 });

  assert.equal(result.current.error, null, "a refresh failure must not become the blocking error");
  assert.deepEqual(ids(result.current.now), ["thing-a"], "the earlier Things stay on screen");
  assert.equal(result.current.hasFetchedOnce, true);
});

test("COURT-050: offline after a load, a failed refetch keeps cached Things and nothing is shown as empty", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  courtImpl = async () => ({ things: [thing], myActorId: ME });
  const { result } = renderCourt();
  await waitFor(() => assert.deepEqual(ids(result.current.now), ["thing-a"]));

  courtImpl = async () => {
    throw new TypeError("Failed to fetch");
  };
  await act(async () => {
    await result.current.refetch();
  });
  await waitFor(() => assert.ok(result.current.refreshError), { timeout: 10_000 });

  assert.equal(result.current.error, null);
  assert.deepEqual(ids(result.current.now), ["thing-a"]);
  assert.equal(result.current.all.length, 1, "the Court is not reported as empty");
});

// ─── COURT-021 ───────────────────────────────────────────────────────────

test("COURT-021: Things with attachmentsUnavailable trigger a refetch after 2.5 s, at most twice", async () => {
  const thing = makeThing("thing-a", "Send the board pack", { attachmentsUnavailable: true });
  // Each read differs (as signed URLs do in production), so React Query
  // structural sharing does not hide the new result from the effect.
  courtImpl = async () => ({ things: [{ ...thing, updatedAt: new Date(Date.now() + courtCalls).toISOString() }], myActorId: ME });
  const { result } = renderCourt();
  await waitFor(() => assert.equal(result.current.hasFetchedOnce, true));
  assert.equal(courtCalls, 1);

  await act(async () => sleep(1_500));
  assert.equal(courtCalls, 1, "no refetch before 2.5 s");

  await act(async () => sleep(1_500));
  assert.equal(courtCalls, 2, "first recovery refetch at about 2.5 s");

  await act(async () => sleep(3_000));
  assert.equal(courtCalls, 3, "a second recovery refetch while attachments are still unavailable");

  await act(async () => sleep(4_000));
  assert.equal(courtCalls, 3, "at most two recovery refetches per identity and context");
});

test("COURT-021: no recovery refetch when every attachment loaded (control)", async () => {
  const thing = makeThing("thing-a", "Send the board pack");
  courtImpl = async () => ({ things: [thing], myActorId: ME });
  const { result } = renderCourt();
  await waitFor(() => assert.equal(result.current.hasFetchedOnce, true));

  await act(async () => sleep(3_000));
  assert.equal(courtCalls, 1);
});
