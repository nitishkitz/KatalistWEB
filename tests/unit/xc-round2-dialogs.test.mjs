import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-DLG-001 (part 1): every web dialog is a labelled modal --
 * role dialog with an accessible name, focus moves in on open and returns to
 * the opener on close, Escape closes, and Tab stays inside. The REAL dialog
 * components render (real Radix Dialog / AlertDialog); only their data hooks,
 * RPCs and avatars are replaced with in-memory stand-ins. No network.
 * Shared checks: tests/support/xc-dialog-a11y.mjs.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement ??= window.HTMLFormElement;
globalThis.Node ??= window.Node;
globalThis.Element ??= window.Element;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
afterEach(() => cleanup());

const toast = Object.assign(() => {}, { success: () => {}, error: () => {}, info: () => {}, message: () => {} });
mock.module("sonner", { namedExports: { toast, Toaster: () => null } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => async () => {}, Link: ({ children }) => h("a", null, children) } });
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: { from: () => ({ select: () => ({}) }), rpc: async () => ({ data: null, error: null }), auth: { getSession: async () => ({ data: { session: null } }) } } },
});
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: "u-me" } }, user: { id: "u-me" } }), getStoredDemoSession: () => null, DEMO_PERSONAS: [] } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: () => false } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work", setContext: () => {} }) } });
mock.module("@/features/buckets/use-bucket-items", {
  namedExports: {
    useAccessibleThings: () => [
      { id: "t1", title: "Send the audit pack", assignee: { id: "a1", name: "Asha Rao", initials: "AR", avatarUrl: null }, ownerImportance: "now", personalPace: null, acknowledgement: "caught", workStatus: "not_started" },
    ],
    useAccessibleLists: () => [{ id: "l1", name: "Launch", coverUrl: null, thingCount: 2, ownerLine: "Asha" }],
  },
});
mock.module("@/features/lists/use-list-meetings", { namedExports: { useListMeetings: () => ({ schedule: { mutateAsync: async () => {}, isPending: false } }) } });
mock.module("@/features/people/use-team", {
  namedExports: { useTeam: () => ({ members: [{ id: "11111111-1111-4111-8111-111111111111", name: "Ravi Kumar", initials: "RK", avatarUrl: null }], isLoading: false }) },
});
mock.module("@/features/things/rpc", { namedExports: { isUuid: (v) => /^[0-9a-f-]{36}$/i.test(String(v)) } });
mock.module("@/features/hub/rpc", {
  namedExports: {
    rpcCreateGroup: async () => ({ id: "g1" }),
    rpcGetOrCreateDm: async () => "dm1",
    rpcSendContactRequest: async () => {},
    rpcRespondContactRequest: async () => {},
    rpcCancelContactRequest: async () => {},
    rpcCreateInvitation: async () => ({ id: "i1", token: "t", email: "a@b.c" }),
    rpcRevokeInvitation: async () => {},
    rpcFindPersonForConnect: async () => null,
    rpcMyConnectHandle: async () => "me-handle",
    rpcListContactMatches: async () => [],
    rpcDisconnectContact: async () => {},
    rpcBlockContact: async () => {},
    connectLink: (handle) => `https://katalist.test/connect/${handle}`,
  },
});
mock.module("@/features/hub/use-conversations", { namedExports: { useConversations: () => ({ conversations: [], refetch: async () => {} }) } });
mock.module("@/features/hub/use-contacts", {
  namedExports: {
    useContacts: () => ({ contacts: [] }),
    useContactRequests: () => ({ incoming: [], outgoing: [] }),
    useInvitations: () => ({ invitations: [] }),
    useRefreshContacts: () => () => {},
  },
});
mock.module("@/features/people/presence", { namedExports: { usePresence: () => new Set() } });
mock.module("@/features/me/use-solved-things", {
  namedExports: {
    useSolvedThings: () => ({
      things: [{ id: "s1", title: "Filed the claim", owner: { id: "a", name: "Asha" }, assignee: { id: "a", name: "Asha" }, context: "work", sortedAt: "2026-12-01T10:00:00Z" }],
      isLoading: false, isError: false, isStale: false, hasNextPage: false, isFetchingNextPage: false, retry: () => {}, fetchNextPage: () => {},
    }),
  },
});
mock.module("@/features/things/use-thing", { namedExports: { useThing: () => ({ thing: null, isLoading: false, error: null, refetch: async () => {} }) } });
mock.module("@/features/court/CourtDetailModal", { namedExports: { CourtDetailModal: () => null } });
const mutation = () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false, error: null });
mock.module("@/features/qa/use-qa", { namedExports: { useQaMutations: () => new Proxy({}, { get: () => mutation() }) } });

const a11y = await import("../support/xc-dialog-a11y.mjs");
const { withOpener, checkLabelledModal } = a11y;
const { AddToBucketDialog } = await import("@/features/buckets/AddToBucketDialog");
const { StartCallDialog } = await import("@/features/calls/StartCallDialog");
const { ListInviteDialog } = await import("@/features/lists/components/ListInviteDialog");
const { ScheduleMeetingDialog } = await import("@/features/lists/ScheduleMeetingDialog");
const { NewGroupDialog } = await import("@/features/hub/components/NewGroupDialog");
const { SolvedThingsDialog } = await import("@/features/me/SolvedThingsDialog");
const { DesignFormDialog } = await import("@/features/designs/DesignFormDialog");
const { FolderNameDialog, DeleteFolderDialog } = await import("@/features/designs/FolderDialogs");
const { CreateFromChangeDialog } = await import("@/features/code-activity/workspace/CreateFromChangeDialog");
const { ManageDialog } = await import("@/features/code-activity/ConnectionPanels");
const { CompleteRunDialog, RetestDialog } = await import("@/features/qa/runs/RunDialogs");
const { ImportReview } = await import("@/features/qa/library/ImportReview");
const { CredentialFormPanel } = await import("@/features/qa/access/CredentialFormPanel");
const { ResourceEditor } = await import("@/features/qa/access/ResourceEditor");
const { ContactsDialog } = await import("@/features/hub/components/ContactsDialog");

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
const wrap = (el) => h(QueryClientProvider, { client: qc() }, el);

const people = [
  { id: "p-asha", name: "Asha Rao", initials: "AR" },
  { id: "p-ravi", name: "Ravi Kumar", initials: "RK" },
];
const list = { id: "l1", name: "Launch plan", members: [], ownerActorId: "owner" };
const draft = { url: "", title: "", notes: "", tags: "", ownerProfileId: "", folderId: "" };
const folder = { id: "f1", name: "Onboarding screens" };
const run = { id: "r1", name: "Sprint 12 regression", buildId: "b1", applicationId: "app1", environmentId: "env1" };
const builds = [
  { id: "b1", identifier: "1.0.0", displayVersion: null, applicationId: "app1", environmentId: "env1" },
  { id: "b2", identifier: "1.0.1", displayVersion: null, applicationId: "app1", environmentId: "env1" },
];
const totals = { pass: 3, fail: 1, blocked: 1, notApplicable: 0, notRun: 0, total: 5 };
const workspaceItem = {
  id: "deployment:d1", kind: "deployment", title: "Deploy production", author: { login: "asha", name: "Asha", avatarUrl: null },
  occurredAt: "2026-12-01T10:00:00Z", branch: "main", baseBranch: null, sha: null, number: null, prState: null, checkState: null,
  checksRevision: null, checks: null, stats: null, statsStatus: "unavailable", savedId: null,
};

/** One entry per component named in XC-DLG-001 (part 1). */
const CASES = [
  ["AddToBucketDialog", () => withOpener(({ open, onClose }) => h(AddToBucketDialog, {
    open, bucketName: "Q4 audit", referencedThingIds: new Set(), referencedListIds: new Set(), onClose, onAdd: async () => {},
  }))],
  ["StartCallDialog", () => withOpener(({ open, onOpenChange }) => h(StartCallDialog, { open, onOpenChange, people, onStart: () => {} }))],
  ["ListInviteDialog", () => withOpener(({ open, onOpenChange }) => h(ListInviteDialog, { open, onOpenChange, list, people, addingPersonId: null, onAdd: async () => {} }))],
  ["ScheduleMeetingDialog", () => withOpener(({ open, onOpenChange }) => h(ScheduleMeetingDialog, { listId: "l1", open, onOpenChange }))],
  ["NewGroupDialog", () => withOpener(({ open, onOpenChange }) => h(NewGroupDialog, { open, onOpenChange }))],
  ["SolvedThingsDialog", () => withOpener(({ open, onOpenChange, openerRef }) => h(SolvedThingsDialog, { open, onOpenChange, returnFocusRef: openerRef }))],
  ["DesignFormDialog", () => withOpener(({ open, onClose, refocusOpener }) => h(DesignFormDialog, {
    open, mode: "add", draft, onDraftChange: () => {}, folders: [], members: [], submitting: false, serverError: null, restoredDraft: false,
    onDiscardDraft: () => {}, onSubmit: () => {}, onClose, onShowExisting: () => {}, onCloseAutoFocus: refocusOpener,
  }))],
  ["FolderNameDialog", () => withOpener(({ open, onClose, refocusOpener }) => h(FolderNameDialog, {
    open, folder: null, submitting: false, serverError: null, onSubmit: () => {}, onClose, onCloseAutoFocus: refocusOpener,
  }))],
  ["DeleteFolderDialog", () => withOpener(({ open, onClose, refocusOpener }) => h(DeleteFolderDialog, {
    folder: open ? folder : null, submitting: false, serverError: null, onConfirm: () => {}, onClose, onCloseAutoFocus: refocusOpener,
  }))],
  ["CreateFromChangeDialog", () => withOpener(({ open, onClose }) => (open ? h(CreateFromChangeDialog, {
    item: workspaceItem, listId: "l1", listName: "Launch plan", role: "owner", ai: { consent: false, available: false }, onClose, onOpenConsent: () => {},
  }) : null))],
  ["ManageDialog (ConnectionPanels.tsx)", () => withOpener(({ open, onOpenChange }) => h(ManageDialog, { open, onOpenChange, repository: "acme/katalist", onDisconnect: () => {} }))],
  ["CompleteRunDialog", () => withOpener(({ open, onOpenChange }) => h(CompleteRunDialog, { listId: "l1", open, onOpenChange, run, totals, onCompleted: () => {} }))],
  ["RetestDialog", () => withOpener(({ open, onOpenChange }) => h(RetestDialog, { listId: "l1", open, onOpenChange, run, builds, totals, onCreated: () => {} }))],
  ["ImportReview", () => withOpener(({ open, onOpenChange }) => h(ImportReview, { open, onOpenChange, onImport: async () => ({ created: 0, updated: 0, skipped: 0, failed: [] }) }))],
  ["CredentialFormPanel", () => withOpener(({ open, onClose }) => (open ? h(CredentialFormPanel, {
    scopeLabel: "Web • Staging", applicationId: "app1", environmentId: "env1", account: null, initialGrants: null, grantsLoading: false,
    members: [], vaultConfigured: true, preview: false, saving: false, error: null, onSave: () => {}, onClose,
  }) : null))],
  ["ResourceEditor", () => withOpener(({ open, onOpenChange }) => h(ResourceEditor, {
    listId: "l1", open, onOpenChange, apps: [], envs: [], resources: [], builds: [], scope: { applicationId: "app1", environmentId: "env1" },
  }))],
  ["ContactsDialog", () => withOpener(({ open, onOpenChange }) => h(ContactsDialog, { open, onOpenChange }))],
];

for (const [name, mount] of CASES) {
  test(`XC-DLG-001: ${name} is a labelled modal with focus in/out, Escape and Tab trap`, async () => {
    const failures = await checkLabelledModal({ mount: () => wrap(mount()) });
    assert.deepEqual(failures, [], `${name}:\n  ${failures.join("\n  ")}`);
  });
}

// ── Harness controls: prove the shared check passes a correct modal and catches a broken one ──
const { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogDescription } = await import("@/components/ui/dialog");

test("XC-DLG-001 harness: a Radix dialog opened by its own DialogTrigger passes every check", async () => {
  const failures = await checkLabelledModal({
    mount: () => h(Dialog, null,
      h(DialogTrigger, { "data-testid": "xc-opener" }, "Open"),
      h(DialogContent, null, h(DialogTitle, null, "Control dialog"), h(DialogDescription, null, "Body"), h("input", { "aria-label": "Field" }))),
  });
  assert.deepEqual(failures, []);
});

test("XC-DLG-001 harness: an unlabelled div role=dialog without a trap or Escape fails name, focus-in, tab-trap and escape", async () => {
  const failures = await checkLabelledModal({
    mount: () => withOpener(({ open }) => (open ? h("div", { role: "dialog" }, h("button", { type: "button" }, "One"), h("button", { type: "button" }, "Two")) : null)),
  });
  assert.deepEqual(failures.map((f) => f.split(":")[0]), ["name", "focus-in", "tab-trap", "tab-trap", "escape"]);
});
