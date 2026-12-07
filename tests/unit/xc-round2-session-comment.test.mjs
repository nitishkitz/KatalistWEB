import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-SESS-003 (web part, comment): the session expired, then a comment is sent.
 * The draft is kept and the person is told to sign in again, not shown "JWT expired".
 * Runs the real useThingComments hook (its real useMutation); only rpcComment, the history
 * reads, the session and toasts are replaced. The expired session is the error PostgREST
 * returns for an expired access token (PGRST301, HTTP 401), as supabase-js surfaces it.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(cleanup);

const expired = () => Object.assign(new Error("JWT expired"), { code: "PGRST301", details: null, hint: null, status: 401 });
let rpcCommentImpl = async () => {};
const toasts = [];
mock.module("sonner", { namedExports: { toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) }) } });
mock.module("@/hooks/useSession", {
  namedExports: { getStoredDemoSession: () => null, useSession: () => ({ session: { user: { id: "profile-1", user_metadata: {} } }, user: { id: "profile-1" } }) },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false } });
mock.module("@/features/things/rpc", { namedExports: { rpcComment: (...args) => rpcCommentImpl(...args) } });
mock.module("@/features/things/local-state", { namedExports: { addCommentLocal: () => {}, getActivity: () => [], getComments: () => [] } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/demo/identities", { namedExports: { currentDemoPerson: () => ({ name: "Demo" }), currentDemoActorId: () => "demo-actor" } });
mock.module("@/features/things/fetch-thing-history", {
  namedExports: {
    fetchThingCommentsPage: async () => ({ rows: [], nextCursor: null }),
    fetchThingActivityPage: async () => ({ rows: [], nextCursor: null }),
  },
});

const { useThingComments } = await import("@/features/things/use-thing-comments");
const { getDraft } = await import("@/features/drafts/session-drafts");

test("XC-SESS-003: an expired session on comment send keeps the draft and asks the person to sign in again", async () => {
  rpcCommentImpl = async () => { throw expired(); };
  toasts.length = 0;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  try {
  const { result } = renderHook(() => useThingComments("thing-1", false), {
    wrapper: ({ children }) => h(QueryClientProvider, { client: qc }, children),
  });
  await act(async () => {
    await result.current.post.mutateAsync({ thingId: "thing-1", body: "Shipped the fix, please check" }).catch(() => {});
  });
  assert.equal(getDraft(qc, "thing-comment", "thing-1")?.value, "Shipped the fix, please check", "the typed comment is kept as the draft");
  const errors = toasts.filter(([k]) => k === "error").map(([, m]) => m);
  assert.ok(errors.length > 0, "an error is shown");
  assert.match(errors.at(-1), /sign in/i, `expected a sign-in message, got "${errors.at(-1)}"`);
  assert.doesNotMatch(errors.at(-1), /jwt/i, "the raw token error is never shown");
  } finally { cleanup(); qc.clear(); }
});
