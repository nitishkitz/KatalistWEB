import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { createElement as h, Fragment, act, forwardRef, useState } from "react";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 07 XC-DLG-004: side panels that act like dialogs close with
 * Escape and leave nothing behind that traps the page once closed (no
 * aria-hidden/inert left on the page, no pointer-events lock, no open dialog,
 * focus not stranded on a removed node). Real panels render; data hooks,
 * canvases and avatars are stand-ins. ConversationWorkspace and the Magic Box
 * assistant panel are in their own files (their module mocks conflict with
 * these): xc-round2-side-panels-hub.test.mjs, xc-round2-side-panels-magicbox.test.mjs.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement ??= window.HTMLFormElement;
globalThis.Node = window.Node;
globalThis.Element = window.Element;
globalThis.HTMLElement = window.HTMLElement;
globalThis.sessionStorage = window.sessionStorage;
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.CSS ??= { escape: (s) => String(s) };
window.HTMLMediaElement.prototype.play = function play() { return Promise.resolve(); };
afterEach(() => cleanup());

const root = path.resolve(import.meta.dirname, "../..");
mock.module(pathToFileURL(path.join(root, "src/features/calls/list-call-panel.css")).href, { namedExports: {} });
const toast = Object.assign(() => {}, { success: () => {}, error: () => {}, info: () => {} });
mock.module("sonner", { namedExports: { toast, Toaster: () => null } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@tanstack/react-router", { namedExports: { Link: ({ children, to }) => h("a", { href: to }, children), useNavigate: () => async () => {} } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: "u-me" } }, user: { id: "u-me" } }), getStoredDemoSession: () => null, DEMO_PERSONAS: [] } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: () => false } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work", setContext: () => {} }) } });
mock.module("@/lib/authed-fetch", { namedExports: { authedFetch: async () => { throw new Error("no network in tests"); } } });
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: { from: () => ({}), rpc: async () => ({ data: null, error: null }), storage: { from: () => ({ createSignedUrl: async (k) => ({ data: { signedUrl: `https://signed/${k}` }, error: null }) }) } } },
});
// ListCallPanel
const noProfiles = [];
mock.module("@/features/people/directory", { namedExports: { useProfileDirectory: () => noProfiles, getProfileIdentities: async () => [], useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/features/calls/call-identity", { namedExports: { useSelfCallIdentity: (n) => ({ name: n ?? "Me", avatarUrl: null }), findCallProfile: () => null, isGenericName: () => false } });
mock.module("@/features/things/PdfCanvas", { namedExports: { PdfCanvas: () => h("div", null, "pdf") } });
mock.module("@/features/calls/AnnotateCanvas", { namedExports: { AnnotateCanvas: forwardRef(() => h("div", { "data-board": true })) } });
mock.module("@/features/thing-references/ThingReferenceDraftTray", { namedExports: { ThingReferenceDraftTray: () => null } });
mock.module("@/features/thing-references/ThingReferencesSection", { namedExports: { ThingReferenceList: () => null } });
const referenceDraft = { references: [], remove: () => {}, clear: () => {}, onPaste: () => {} };
mock.module("@/features/thing-references/use-reference-draft", { namedExports: { useReferenceDraft: () => referenceDraft } });
const chat = {
  messages: [], isLoading: false, error: null, hasMore: false, olderError: false, isLoadingOlder: false, loadOlder: async () => {}, retry: async () => {}, removeFailed: () => {},
  send: { mutateAsync: async () => {}, isPending: false }, uploadAttachment: async () => ({}),
};
mock.module("@/features/lists/use-list-messages", {
  namedExports: { useListMessages: () => chat, useListAttachmentHistory: () => attachmentHistory },
});
// HubFilesPanel
const idleMutation = { mutateAsync: async () => {}, mutate: () => {}, isPending: false };
const hubFilesResult = { files: [], isLoading: false, error: null, createFolder: idleMutation, upload: idleMutation, rename: idleMutation, remove: idleMutation, pin: idleMutation };
const attachmentHistory = { messages: [], error: null, hasMore: false, isLoadingMore: false, loadMore: async () => {} };
mock.module("@/features/hub/use-hub-files", {
  namedExports: {
    useHubFiles: () => hubFilesResult,
    getHubFileUrl: async () => "https://signed.example/x",
    searchHubFiles: async () => [],
  },
});
// CourtBucketsSidePanel
mock.module("@/features/things/rpc", { namedExports: { rpcAddToBucket: async () => ({ ok: true }), rpcCreateBucket: async () => ({ id: "b-new" }), isUuid: () => true } });
// Hook stand-ins return stable objects, like the real React Query hooks, so effects keyed on them do not loop.
const bucketsResult = { buckets: [{ id: "b1", name: "Q3 Research", context: "work", itemCount: 2 }], isLoading: false };
mock.module("@/features/buckets/use-buckets", { namedExports: { useBuckets: () => bucketsResult } });
// ActivityView (ChangeOverlay)
const SHA = "a".repeat(40);
const change = {
  id: "c1", kind: "pull_request", title: "Fix the login race", number: 7, prState: "open", author: { name: "ana", kind: "user" }, headBranch: "fix", baseBranch: "main",
  headSha: SHA, updatedAt: "2026-12-07T09:00:00Z", additions: 3, deletions: 1, changedFiles: 1, sourceUrl: "https://github.com/acme/web/pull/7", commitUrl: null,
  description: null, checkState: "none", checksRevision: null, checksStale: false, checks: [], checksPartial: false, files: [], filesPartial: false, gap: null,
};
const feedResult = {
  phase: { kind: "ready", data: { repositoryFullName: "acme/web", freshness: { lastSyncedAt: "2026-12-07T09:00:00Z", syncStatus: "ok" }, changes: [change] }, nextCursor: null, connectionStatus: "active" },
  refreshing: false, loadingMore: false, notice: null, refresh: async () => {}, loadMore: async () => {}, reload: async () => {},
};
const detailResult = { phase: { kind: "loading" }, retry: () => {} };
const candidatesResult = { candidates: [], loading: false, error: null, retryable: false, retry: () => {} };
mock.module("@/features/code-activity/live/use-feed", {
  namedExports: { useLiveFeed: () => feedResult, useChangeDetail: () => detailResult, useAssigneeCandidates: () => candidatesResult },
});
// TestLibrary
const qaMutationResult = { mutate: () => {}, mutateAsync: async () => {}, reset: () => {}, isPending: false, error: null };
const qaMutations = new Proxy({}, { get: () => qaMutationResult });
const qaAccess = { api: {} };
const qaCases = { items: [], isLoading: false, isError: false, error: null, hasNextPage: false, isFetchingNextPage: false, isFetchNextPageError: false, fetchNextPage: async () => {}, refetch: async () => {} };
const qaViews = { data: [] };
mock.module("@/features/qa/use-qa", {
  namedExports: { useQaAccess: () => qaAccess, useQaCases: () => qaCases, useQaMutations: () => qaMutations, useQaSavedViews: () => qaViews },
});
// TourSettings
const tourResult = { state: { tours: {} }, ready: true, requestTour: () => {}, resetAll: async () => {}, supported: true };
mock.module("@/features/tour/use-tour", { namedExports: { useTour: () => tourResult } });

const { checkSidePanel, withOpener } = await import("../support/xc-dialog-a11y.mjs");
const { ListCallPanel } = await import("@/features/calls/ListCallPanel");
const { HubFilesPanel } = await import("@/features/hub/components/HubFilesPanel");
const { CourtBucketsSidePanel } = await import("@/features/court/CourtBucketsSidePanel");
const { ActivityView } = await import("@/features/code-activity/ActivityView");
const { FileDiffPanel } = await import("@/features/code-activity/workspace/DiffView");
const { TestLibrary } = await import("@/features/qa/library/TestLibrary");
const { TourSettings } = await import("@/features/me/TourSettings");

const wrap = (el) => h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }) }, h(InteractionBlockerProvider, null, el));
const report = (name, failures) => assert.deepEqual(failures, [], `${name}:\n  ${failures.join("\n  ")}`);
const leaveCalls = [];
function callControls() {
  const fn = (name) => () => { if (name === "leave") leaveCalls.push(name); };
  return {
    joined: true, connecting: false, localStream: null, screenStream: null,
    participants: [{ id: "bbb:s2", name: "Ravi", profileId: "bbb", avatarUrl: null, stream: { getTracks: () => [], getVideoTracks: () => [], getAudioTracks: () => [] }, connection: "connected", muted: false, cameraOff: false, sharing: false, whiteboardOpen: false, docUrl: null, docName: null, docKind: null, raisedHand: false }],
    muted: false, cameraOff: false, sharing: false, reactions: [], drawOps: [],
    screenSharerId: null, whiteboardOpenerId: null, docOpenerId: null, docUrl: null, docName: null, docKind: null, docPage: 1,
    raisedHandQueue: [], handRaised: false, lifecycle: "connected", lastError: null, lastErrorKind: null,
    join: async () => true, leave: fn("leave"), toggleMute: fn("m"), toggleCamera: fn("c"), toggleScreenShare: async () => {}, sendReaction: fn("r"), sendDraw: fn("d"),
    toggleHand: fn("h"), toggleWhiteboard: fn("w"), openDoc: fn("o"), closeDoc: fn("x"), setDocPage: fn("p"),
  };
}

test("XC-DLG-004: ListCallPanel closes (minimizes) with Escape, keeps the call, and does not trap the page", async () => {
  window.history.replaceState(null, "", "/lists/l1");
  leaveCalls.length = 0;
  const failures = await checkSidePanel({
    mount: () => wrap(h(ListCallPanel, { call: callControls(), selfName: "Me", listId: "l1", title: "Clinic rollout" })),
    getPanel: () => screen.queryByRole("dialog", { name: "Clinic rollout call" }),
    closeControl: () => screen.queryByRole("button", { name: "Minimize call" }),
  });
  report("ListCallPanel", failures);
  assert.deepEqual(leaveCalls, [], "Escape must not hang up the call");
});

test("XC-DLG-004: HubFilesPanel image preview closes with Escape and does not trap the page", async () => {
  const chatAttachments = [{ id: "m1", attachment: { key: "k/photo.png", name: "photo.png", mime: "image/png", size: 2048, url: "https://signed.example/photo.png" }, author: "Bala", at: "2026-12-07T09:00:00Z" }];
  const failures = await checkSidePanel({
    mount: () => wrap(h(HubFilesPanel, { listId: "l1", conversationTitle: "Design crew", chatAttachments })),
    open: async () => {
      const link = screen.getByText("photo.png").closest("a");
      link.focus();
      await act(async () => { fireEvent.click(link); });
    },
    getPanel: () => screen.queryByRole("dialog", { name: "photo.png" }),
  });
  report("HubFilesPanel preview", failures);
});

test("XC-DLG-004: CourtBucketsSidePanel closes with Escape and does not trap the page", async () => {
  const failures = await checkSidePanel({
    mount: () => wrap(withOpener(({ open, onClose }) => (open ? h(CourtBucketsSidePanel, { onClose }) : null))),
    getPanel: () => screen.queryByRole("button", { name: "Close Buckets panel" })?.closest("aside") ?? null,
    closeControl: () => screen.queryByRole("button", { name: "Close Buckets panel" }),
  });
  report("CourtBucketsSidePanel", failures);
});

test("XC-DLG-004: ChangeOverlay (ActivityView.tsx) closes with Escape and does not trap the page", async () => {
  const failures = await checkSidePanel({
    mount: () => wrap(h(ActivityView, { listId: "l1", listName: "Launch plan", role: "owner", suspended: false, ai: { consent: false, available: false }, onManage: () => {}, onOpenConsent: () => {} })),
    open: async () => {
      const row = document.querySelector('[data-change-id="c1"]');
      row.focus();
      await act(async () => { fireEvent.click(row); });
    },
    getPanel: () => screen.queryByRole("dialog", { name: "Fix the login race" }),
  });
  report("ChangeOverlay", failures);
});

test("XC-DLG-004: FileDiffPanel (DiffView.tsx) expanded patch closes with Escape and does not trap the page", async () => {
  const file = { path: "src/auth/login.ts", status: "modified", additions: 1, deletions: 1, patchState: "available", patch: "@@ -1 +1 @@\n-const a = 1;\n+const a = 2;" };
  const failures = await checkSidePanel({
    mount: () => h(FileDiffPanel, { file, revision: SHA, openUrl: null, mode: "unified" }),
    open: async () => {
      const btn = screen.getByRole("button", { name: "Expand src/auth/login.ts" });
      btn.focus();
      await act(async () => { fireEvent.click(btn); });
    },
    getPanel: () => screen.queryByRole("dialog", { name: "src/auth/login.ts" }),
  });
  report("FileDiffPanel", failures);
});

test("XC-DLG-004: TestLibrary.tsx case drawer closes with Escape and does not trap the page", async () => {
  const failures = await checkSidePanel({
    mount: () => wrap(h(TestLibrary, { listId: "l1", canManage: true, onCreateRun: () => {}, onDirtyChange: () => {} })),
    open: async () => {
      const add = screen.getAllByRole("button", { name: /Add case/ })[0];
      add.focus();
      await act(async () => { fireEvent.click(add); });
    },
    getPanel: () => screen.queryByRole("complementary", { name: "New test case" }),
    closeControl: () => screen.queryByRole("button", { name: "Close case panel" }),
  });
  report("TestLibrary case drawer", failures);
});

test("XC-DLG-004: TourSettings.tsx Reset tours confirmation closes with Escape and does not trap the page", async () => {
  const failures = await checkSidePanel({
    mount: () => h(TourSettings),
    open: async () => {
      const btn = screen.getByRole("button", { name: /^Reset/ });
      btn.focus();
      await act(async () => { fireEvent.click(btn); });
    },
    getPanel: () => screen.queryByRole("alertdialog", { name: "Reset tour progress?" }),
  });
  report("TourSettings", failures);
});
