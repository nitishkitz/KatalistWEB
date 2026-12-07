import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h, useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-DBL-005 (web-unit): every web dialog with a create or confirm button disables it
 * while the action is pending, so a double click acts once. The REAL dialogs render (real Radix);
 * the action each one starts is held open by a deferred promise, and where a dialog reads a
 * React Query mutation (ScheduleMeetingDialog, CompleteRunDialog, RetestDialog) or a parent's
 * submitting flag (FolderNameDialog, DesignFormDialog via DesignsRoot.tsx:666/695, ListInviteDialog
 * via lists.$listId.tsx:513-518) a real useMutation / the parent's own sequence drives it.
 * The "double click" is two clicks on the same button 30 ms apart, well inside a human double click.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement ??= window.HTMLFormElement;
globalThis.Node ??= window.Node;
globalThis.Element ??= window.Element;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const pending = [];
function deferred(name) {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  const entry = { name, promise, resolve };
  pending.push(entry);
  return entry;
}
const calls = {};
const count = (name) => { calls[name] = (calls[name] ?? 0) + 1; };
/** An action that records the call and stays pending until the test settles it. */
const held = (name, value) => () => { count(name); return deferred(name).promise.then(() => value); };

afterEach(async () => {
  for (const d of pending.splice(0)) d.resolve();
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  cleanup();
  for (const k of Object.keys(calls)) delete calls[k];
});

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
mock.module("@/components/ui/date-time-field", {
  namedExports: { DateTimeField: ({ value, onChange, type, id }) => h("input", { id, type: "text", "data-kind": type, value, onChange }) },
});
mock.module("@/features/buckets/use-bucket-items", {
  namedExports: {
    useAccessibleThings: () => [
      { id: "t1", title: "Send the audit pack", assignee: { id: "a1", name: "Asha Rao", initials: "AR", avatarUrl: null }, ownerImportance: "now", personalPace: null, acknowledgement: "caught", workStatus: "not_started" },
    ],
    useAccessibleLists: () => [],
  },
});
mock.module("@/features/lists/use-list-meetings", {
  namedExports: { useListMeetings: () => ({ schedule: useMutation({ mutationFn: held("schedule") }) }) },
});
const RAVI = "11111111-1111-4111-8111-111111111111";
mock.module("@/features/people/use-team", {
  namedExports: { useTeam: () => ({ members: [{ id: RAVI, name: "Ravi Kumar", initials: "RK", avatarUrl: null }], isLoading: false }) },
});
mock.module("@/features/things/rpc", { namedExports: { isUuid: (v) => /^[0-9a-f-]{36}$/i.test(String(v)) } });
mock.module("@/features/hub/rpc", { namedExports: { rpcCreateGroup: held("createGroup", { id: "g1" }) } });
mock.module("@/features/hub/use-conversations", { namedExports: { useConversations: () => ({ conversations: [], refetch: async () => {} }) } });
mock.module("@/features/qa/use-qa", {
  namedExports: {
    useQaMutations: () => ({
      completeRun: useMutation({ mutationFn: held("completeRun") }),
      createRetestRun: useMutation({ mutationFn: held("createRetestRun", { id: "r2" }) }),
    }),
  },
});
mock.module("@/features/code-activity/live/workspace-api", {
  namedExports: {
    workspaceApi: {
      registerSource: async () => ({ ok: true, data: { sourceId: "src-1", revisionSha: "abc1234def", title: "Fix the login race", url: null } }),
      confirm: held("workspaceConfirm", { ok: true, data: { thingId: "t-new", replayed: false } }),
    },
  },
});
mock.module("@/features/code-activity/live/use-feed", {
  namedExports: {
    useAssigneeCandidates: () => ({ candidates: [{ actorId: "a1", name: "Asha", role: "owner", isSelf: true }], loading: false, error: null, retryable: false, retry: () => {} }),
    useChangeDetail: () => ({ phase: { kind: "loading" }, retry: () => {} }),
    useLiveFeed: () => ({}),
  },
});

const { AddToBucketDialog } = await import("@/features/buckets/AddToBucketDialog");
const { StartCallDialog } = await import("@/features/calls/StartCallDialog");
const { ListInviteDialog } = await import("@/features/lists/components/ListInviteDialog");
const { ScheduleMeetingDialog } = await import("@/features/lists/ScheduleMeetingDialog");
const { NewGroupDialog } = await import("@/features/hub/components/NewGroupDialog");
const { DesignFormDialog } = await import("@/features/designs/DesignFormDialog");
const { FolderNameDialog } = await import("@/features/designs/FolderDialogs");
const { CreateFromChangeDialog } = await import("@/features/code-activity/workspace/CreateFromChangeDialog");
const { CompleteRunDialog, RetestDialog } = await import("@/features/qa/runs/RunDialogs");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function mount(el) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, el)); });
  await act(async () => { await sleep(0); });
}
const dialog = () => screen.getByRole("dialog");
async function type(el, value) { await act(async () => { fireEvent.change(el, { target: { value } }); }); }

/** Two clicks on the same button, 30 ms apart. Returns whether the button was disabled between them. */
async function doubleClick(button) {
  await act(async () => { fireEvent.click(button); });
  await act(async () => { await sleep(30); });
  const disabledBetween = !button.isConnected || button.disabled;
  await act(async () => { fireEvent.click(button); });
  await act(async () => { await sleep(10); });
  return disabledBetween;
}

/** Parent that keeps the dialog open/closed in state, as every real caller does. */
function Open({ render: r }) {
  const [open, setOpen] = useState(true);
  return r({ open, setOpen });
}

const CASES = [
  ["AddToBucketDialog", "add", async () => {
    await mount(h(Open, { render: ({ open, setOpen }) => h(AddToBucketDialog, { open, bucketName: "Q4 audit", referencedThingIds: new Set(), referencedListIds: new Set(), onClose: () => setOpen(false), onAdd: held("add") }) }));
    await act(async () => { fireEvent.click(within(dialog()).getByRole("button", { name: /Send the audit pack/ })); });
    return within(dialog()).getByRole("button", { name: "Add 1" });
  }],
  ["StartCallDialog", "startCall", async () => {
    await mount(h(Open, { render: ({ open, setOpen }) => h(StartCallDialog, { open, onOpenChange: setOpen, people: [{ id: "p1", name: "Ravi Kumar", initials: "RK" }], onStart: () => count("startCall") }) }));
    return within(dialog()).getByRole("button", { name: "Start Call" });
  }],
  ["ListInviteDialog", "addMember", async () => {
    // Mirrors the real parent, src/routes/lists.$listId.tsx:513-518: it marks the person as being added, then awaits the RPC.
    function Parent() {
      const [adding, setAdding] = useState(null);
      const onAdd = async (person) => { setAdding(person.id); try { await held("addMember")(); } finally { setAdding(null); } };
      return h(ListInviteDialog, { open: true, onOpenChange: () => {}, list: { id: "l1", name: "Launch plan", members: [], ownerActorId: "owner" }, people: [{ id: "p-ravi", name: "Ravi Kumar", initials: "RK" }], addingPersonId: adding, onAdd });
    }
    await mount(h(Parent));
    return within(dialog()).getByRole("button", { name: "Add" });
  }],
  ["ScheduleMeetingDialog", "schedule", async () => {
    await mount(h(Open, { render: ({ open, setOpen }) => h(ScheduleMeetingDialog, { listId: "l1", open, onOpenChange: setOpen }) }));
    await type(document.getElementById("meeting-title"), "Sprint review");
    await type(document.getElementById("meeting-starts"), "2026-12-10T10:00");
    return within(dialog()).getByRole("button", { name: "Schedule" });
  }],
  ["NewGroupDialog", "createGroup", async () => {
    await mount(h(Open, { render: ({ open, setOpen }) => h(NewGroupDialog, { open, onOpenChange: setOpen }) }));
    await type(within(dialog()).getByPlaceholderText("Group name"), "Launch crew");
    await act(async () => { fireEvent.click(within(dialog()).getByRole("button", { name: /Ravi Kumar/ })); });
    return within(dialog()).getByRole("button", { name: "Create group" });
  }],
  ["FolderNameDialog", "createFolder", async () => {
    // As DesignsRoot.tsx:695: submitting is the folder mutation's isPending.
    function Parent() {
      const m = useMutation({ mutationFn: held("createFolder") });
      return h(FolderNameDialog, { open: true, folder: null, submitting: m.isPending, serverError: null, onSubmit: (name) => m.mutate(name), onClose: () => {}, onCloseAutoFocus: () => {} });
    }
    await mount(h(Parent));
    await type(within(dialog()).getByLabelText("Folder name"), "Onboarding");
    return within(dialog()).getByRole("button", { name: "Create folder" });
  }],
  ["DesignFormDialog", "addDesign", async () => {
    // As DesignsRoot.tsx:179/666: submitting is the add/update mutation's isPending.
    function Parent() {
      const m = useMutation({ mutationFn: held("addDesign") });
      const [draft, setDraft] = useState({ url: "https://www.figma.com/design/AbCdEf123456/Home?node-id=1-2", title: "Home screen", notes: "", tags: "", ownerProfileId: "", folderId: "" });
      return h(DesignFormDialog, {
        open: true, mode: "add", draft, onDraftChange: (patch) => setDraft((d) => ({ ...d, ...patch })), folders: [], members: [], submitting: m.isPending, serverError: null, restoredDraft: false,
        onDiscardDraft: () => {}, onSubmit: (d) => m.mutate(d), onClose: () => {}, onShowExisting: () => {}, onCloseAutoFocus: () => {},
      });
    }
    await mount(h(Parent));
    return within(dialog()).getByRole("button", { name: "Add design" });
  }],
  ["CreateFromChangeDialog", "workspaceConfirm", async () => {
    const item = {
      id: "commit:abc1234def", kind: "commit", title: "Fix the login race", author: { login: "asha", name: "Asha", avatarUrl: null },
      occurredAt: "2026-12-01T10:00:00Z", branch: "main", baseBranch: null, sha: "abc1234def", number: null, prState: null, checkState: null,
      checksRevision: null, checks: null, stats: null, statsStatus: "unavailable", savedId: null,
    };
    await mount(h(CreateFromChangeDialog, { item, listId: "l1", listName: "Launch plan", role: "owner", ai: { consent: false, available: false }, onClose: () => {}, onOpenConsent: () => {} }));
    await act(async () => { await sleep(5); });
    await act(async () => { fireEvent.change(within(dialog()).getByLabelText("Assignee"), { target: { value: "a1" } }); });
    return within(dialog()).getByRole("button", { name: "Create Thing" });
  }],
  ["CompleteRunDialog", "completeRun", async () => {
    const run = { id: "r1", name: "Sprint 12 regression", buildId: "b1", applicationId: "app1", environmentId: "env1" };
    await mount(h(Open, { render: ({ open, setOpen }) => h(CompleteRunDialog, { listId: "l1", open, onOpenChange: setOpen, run, totals: { pass: 4, fail: 1, blocked: 0, notApplicable: 0, notRun: 0, total: 5 }, onCompleted: () => {} }) }));
    return within(dialog()).getByRole("button", { name: "Complete run" });
  }],
  ["RetestDialog", "createRetestRun", async () => {
    const run = { id: "r1", name: "Sprint 12 regression", buildId: "b1", applicationId: "app1", environmentId: "env1" };
    const builds = [
      { id: "b1", identifier: "1.0.0", displayVersion: null, applicationId: "app1", environmentId: "env1" },
      { id: "b2", identifier: "1.0.1", displayVersion: null, applicationId: "app1", environmentId: "env1" },
    ];
    await mount(h(Open, { render: ({ open, setOpen }) => h(RetestDialog, { listId: "l1", open, onOpenChange: setOpen, run, builds, totals: { pass: 3, fail: 1, blocked: 1, notApplicable: 0, notRun: 0, total: 5 }, onCreated: () => {} }) }));
    return within(dialog()).getByRole("button", { name: "Start retest" });
  }],
];

for (const [name, action, setup] of CASES) {
  test(`XC-DBL-005: ${name}: the confirm button disables while pending and a double click acts once`, async () => {
    const button = await setup();
    assert.equal(button.disabled, false, `${name}: the button starts enabled`);
    const disabledBetween = await doubleClick(button);
    assert.equal(calls[action] ?? 0, 1, `${name}: a double click must start the action exactly once`);
    assert.ok(disabledBetween, `${name}: the button is disabled (or the dialog closed) while the action is pending`);
  });
}

test("XC-DBL-005 harness: a button that does not disable while pending is caught (control)", async () => {
  await mount(h("button", { type: "button", onClick: held("unguarded") }, "Go"));
  const disabledBetween = await doubleClick(screen.getByRole("button", { name: "Go" }));
  assert.equal(calls.unguarded, 2, "the double click reached the action twice");
  assert.equal(disabledBetween, false);
});
