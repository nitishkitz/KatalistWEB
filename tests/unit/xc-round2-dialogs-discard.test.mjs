import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h, Fragment, act, useRef, useState } from "react";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-DLG-002 and XC-DLG-003 (component part).
 * DLG-002: dialogs that hold typed input do not throw it away on Escape or an
 * outside click without asking first.
 * DLG-003: destructive confirmations name the object being removed and put
 * initial focus on Cancel (DeleteFolderDialog and LoggedInDevices.tsx here;
 * the Me page and Bucket page confirmations are in
 * xc-round2-dialogs-destructive-me.test.mjs and
 * xc-round2-dialogs-destructive-bucket.test.mjs).
 * Real dialog components and real Radix; only data hooks, RPCs, TipTap and
 * avatars are stand-ins. No network.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement ??= window.HTMLFormElement;
globalThis.Node ??= window.Node;
globalThis.Element ??= window.Element;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.CSS ??= { escape: (s) => String(s) };
afterEach(() => cleanup());

const toast = Object.assign(() => {}, { success: () => {}, error: () => {}, info: () => {}, message: () => {} });
mock.module("sonner", { namedExports: { toast, Toaster: () => null } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@tanstack/react-router", { namedExports: { useNavigate: () => async () => {}, Link: ({ children }) => h("a", null, children) } });
mock.module("@/hooks/useSession", { namedExports: { useSession: () => ({ session: { user: { id: "u-me" } }, user: { id: "u-me", app_metadata: {} } }), getStoredDemoSession: () => null, DEMO_PERSONAS: [] } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: () => false } });
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work", setContext: () => {} }) } });
mock.module("@/features/lists/use-list-meetings", { namedExports: { useListMeetings: () => ({ schedule: { mutateAsync: async () => {}, isPending: false } }) } });
mock.module("@/features/people/use-team", { namedExports: { useTeam: () => ({ members: [], isLoading: false }) } });
mock.module("@/features/things/rpc", { namedExports: { isUuid: () => true, rpcCreateThing: async () => ({ id: "new-thing" }) } });
mock.module("@/features/hub/rpc", { namedExports: { rpcCreateGroup: async () => ({ id: "g1" }) } });
mock.module("@/features/hub/use-conversations", { namedExports: { useConversations: () => ({ conversations: [], refetch: async () => {} }) } });
const mutation = () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false, error: null });
mock.module("@/features/qa/use-qa", { namedExports: { useQaMutations: () => new Proxy({}, { get: () => mutation() }) } });
mock.module("@/features/code-activity/live/workspace-api", {
  namedExports: {
    workspaceApi: {
      registerSource: async () => ({ ok: true, data: { sourceId: "src-1", revisionSha: "abc1234def", title: "Fix the login race", url: null } }),
      confirm: async () => ({ ok: true, data: { thingId: "t-new", replayed: false } }),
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
// NoteEditor (BucketNotesWorkspace.tsx): TipTap stand-in, same as bucket-notes-workspace-catalogue.test.mjs.
mock.module("@tiptap/react", {
  namedExports: {
    useEditor: (opts) => {
      const ref = useRef(null);
      if (!ref.current) {
        const ed = {
          text: "", sel: { from: 0, to: 0 }, opts,
          getText: () => ed.text,
          getJSON: () => ({ type: "doc", content: [{ type: "paragraph", content: ed.text ? [{ type: "text", text: ed.text }] : [] }] }),
          get state() { return { doc: { textBetween: (f, t) => ed.text.slice(f, t) }, selection: ed.sel }; },
        };
        ref.current = ed;
      }
      return ref.current;
    },
    EditorContent: function EditorContent({ editor }) {
      const [, force] = useState(0);
      return h("textarea", {
        "aria-label": "Note body",
        value: editor.text,
        onChange: (e) => { editor.text = e.target.value; force((n) => n + 1); editor.opts.onUpdate({ editor }); },
      });
    },
  },
});
mock.module("@tiptap/starter-kit", { defaultExport: { configure: () => ({}) } });
mock.module("@tiptap/extension-placeholder", { defaultExport: { configure: () => ({}) } });
mock.module("@/features/things/PdfCanvas", { namedExports: { PdfCanvas: () => null } });
mock.module("@/features/buckets/use-bucket-items", { namedExports: { useAccessibleThings: () => [], useAccessibleLists: () => [] } });
mock.module("@/features/buckets/use-bucket-note-summaries", { namedExports: { useBucketNoteSummaries: () => ({ data: {} }) } });
mock.module("@/features/buckets/use-bucket-note-files", {
  namedExports: { useBucketNoteFiles: () => ({ files: [], loading: false, storageError: null, upload: async () => {}, remove: async () => {} }) },
});
const chain = () => {
  const node = { select: () => node, eq: () => node, upsert: () => node, delete: () => node, single: async () => ({ data: null, error: null }), then: (res) => res({ data: [], error: null }) };
  return node;
};
mock.module("@/integrations/supabase/client", { namedExports: { supabase: { from: () => chain(), rpc: async () => ({ data: null, error: null }) } } });
// LoggedInDevices.tsx
const devices = [
  { id: "s-current", user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", created_at: null, last_used_at: "2026-12-07T08:00:00Z", is_current: true },
  { id: "s-phone", user_agent: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36", created_at: null, last_used_at: "2026-12-06T08:00:00Z", is_current: false },
];
const revokeCalls = [];
const signOutOthersCalls = [];
mock.module("@/features/me/devices/use-logged-in-devices", {
  namedExports: {
    useLoggedInDevices: () => ({
      data: devices, isLoading: false, isError: false, error: null, refetch: async () => {}, demoSession: false,
      revoke: { mutateAsync: async (id) => { revokeCalls.push(id); }, isPending: false },
      signOutOthers: { mutateAsync: async () => { signOutOthersCalls.push(true); }, isPending: false },
    }),
  },
});

const { withOpener, checkKeepsTypedInput, checkDestructiveConfirm, settle } = await import("../support/xc-dialog-a11y.mjs");
const { ListInviteDialog } = await import("@/features/lists/components/ListInviteDialog");
const { ScheduleMeetingDialog } = await import("@/features/lists/ScheduleMeetingDialog");
const { NewGroupDialog } = await import("@/features/hub/components/NewGroupDialog");
const { DesignFormDialog } = await import("@/features/designs/DesignFormDialog");
const { FolderNameDialog, DeleteFolderDialog } = await import("@/features/designs/FolderDialogs");
const { CreateFromChangeDialog } = await import("@/features/code-activity/workspace/CreateFromChangeDialog");
const { BucketNotesWorkspace } = await import("@/features/buckets/BucketNotesWorkspace");
const { CredentialFormPanel } = await import("@/features/qa/access/CredentialFormPanel");
const { ResourceEditor } = await import("@/features/qa/access/ResourceEditor");
const { LoggedInDevices } = await import("@/features/me/devices/LoggedInDevices");

const wrap = (el) => h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }) }, el);
const byLabel = (re) => () => screen.queryAllByLabelText(re)[0] ?? null;
const byPlaceholder = (text) => () => screen.queryByPlaceholderText(text);

const list = { id: "l1", name: "Launch plan", members: [], ownerActorId: "owner" };
const people = [{ id: "p-asha", name: "Asha Rao", initials: "AR" }];
const EMPTY_DRAFT = { url: "", title: "", notes: "", tags: "", ownerProfileId: "", folderId: "" };

function DesignFormHost() {
  // The parent owns the draft, as DesignsRoot.tsx does.
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  return h(Fragment, null,
    h("button", { type: "button", "data-testid": "xc-opener", onClick: () => setOpen(true) }, "Add design"),
    h(DesignFormDialog, {
      open, mode: "add", draft, onDraftChange: setDraft, folders: [], members: [], submitting: false, serverError: null, restoredDraft: false,
      onDiscardDraft: () => setDraft(EMPTY_DRAFT), onSubmit: () => {}, onClose: () => setOpen(false), onShowExisting: () => {}, onCloseAutoFocus: () => {},
    }));
}

function NotesHost() {
  const note = { id: "n1", title: "Kickoff notes", body: "", contentJson: null, plainText: "", pinnedAt: null, revision: 1, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-05T10:00:00Z" };
  const notesApi = {
    notes: [note], isLoading: false, error: null, refetch: async () => {},
    create: { mutateAsync: async () => "n2" }, remove: { mutateAsync: async () => {} }, pin: { mutateAsync: async () => {} },
    saveRich: async (input) => input.revision + 1,
  };
  return h(BucketNotesWorkspace, { context: "work", myActorId: "actor-me", notesApi, onOpenThing: () => {}, addThingToBucket: async () => {} });
}

const commitItem = {
  id: "commit:abc1234def", kind: "commit", title: "Fix the login race", author: { login: "asha", name: "Asha", avatarUrl: null },
  occurredAt: "2026-12-01T10:00:00Z", branch: "main", baseBranch: null, sha: "abc1234def", number: null, prState: null, checkState: null,
  checksRevision: null, checks: null, stats: null, statsStatus: "unavailable", savedId: null,
};

/** [component, mount, field locator, optional open] for XC-DLG-002. */
const TYPED = [
  ["ListInviteDialog", () => withOpener(({ open, onOpenChange }) => h(ListInviteDialog, { open, onOpenChange, list, people, addingPersonId: null, onAdd: async () => {} })), byPlaceholder("Search team members")],
  ["ScheduleMeetingDialog", () => withOpener(({ open, onOpenChange }) => h(ScheduleMeetingDialog, { listId: "l1", open, onOpenChange })), byLabel(/^Title$/)],
  ["NewGroupDialog", () => withOpener(({ open, onOpenChange }) => h(NewGroupDialog, { open, onOpenChange })), byPlaceholder("Group name")],
  ["DesignFormDialog", () => h(DesignFormHost), byLabel(/^Title/)],
  ["FolderNameDialog", () => withOpener(({ open, onClose }) => h(FolderNameDialog, { open, folder: null, submitting: false, serverError: null, onSubmit: () => {}, onClose, onCloseAutoFocus: () => {} })), byLabel(/^Folder name$/)],
  ["CreateFromChangeDialog", () => withOpener(({ open, onClose }) => (open ? h(CreateFromChangeDialog, {
    item: commitItem, listId: "l1", listName: "Launch plan", role: "owner", ai: { consent: false, available: false }, onClose, onOpenConsent: () => {},
  }) : null)), byLabel(/^Notes/)],
  ["NoteEditor (BucketNotesWorkspace.tsx)", () => h(NotesHost), byLabel(/^Note title$/), async () => {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Open note Kickoff notes" })); });
  }],
  ["CredentialFormPanel", () => withOpener(({ open, onClose }) => (open ? h(CredentialFormPanel, {
    scopeLabel: "Web • Staging", applicationId: "app1", environmentId: "env1", account: null, initialGrants: null, grantsLoading: false,
    members: [], vaultConfigured: true, preview: false, saving: false, error: null, onSave: () => {}, onClose,
  }) : null)), byLabel(/^Account name$/)],
  ["ResourceEditor", () => withOpener(({ open, onOpenChange }) => h(ResourceEditor, {
    listId: "l1", open, onOpenChange, apps: [], envs: [], resources: [], builds: [], scope: { applicationId: "app1", environmentId: "env1" },
  })), byLabel(/^Label$/)],
];

for (const [name, mount, field, open] of TYPED) {
  test(`XC-DLG-002: ${name} asks before discarding typed input on Escape or outside click`, async () => {
    const { failures } = await checkKeepsTypedInput({ mount: () => wrap(mount()), field, open });
    assert.deepEqual(failures, [], `${name}:\n  ${failures.join("\n  ")}`);
  });
}

// ── XC-DLG-003 ─────────────────────────────────────────────────────────────
const failuresText = (name, failures) => `${name}:\n  ${failures.join("\n  ")}`;

test("XC-DLG-003: DeleteFolderDialog names the folder being deleted and focuses Cancel first", async () => {
  const folder = { id: "f1", name: "Onboarding screens" };
  const failures = await checkDestructiveConfirm({
    objectName: "Onboarding screens",
    mount: () => withOpener(({ open, onClose }) => h(DeleteFolderDialog, {
      folder: open ? folder : null, submitting: false, serverError: null, onConfirm: () => {}, onClose, onCloseAutoFocus: () => {},
    })),
  });
  assert.deepEqual(failures, [], failuresText("DeleteFolderDialog", failures));
});

test("XC-DLG-003: LoggedInDevices.tsx per-device Log out confirmation names the device and focuses Cancel first", async () => {
  const failures = await checkDestructiveConfirm({
    objectName: "Chrome on Android",
    mount: () => wrap(h(LoggedInDevices)),
    opener: () => screen.getByRole("button", { name: /^Log out$/ }),
    open: async (btn) => { btn.focus(); await act(async () => { fireEvent.click(btn); }); },
  });
  assert.deepEqual(failures, [], failuresText("LoggedInDevices per-device", failures));
  assert.deepEqual(revokeCalls, [], "nothing is revoked until the confirmation is accepted");
});

test("XC-DLG-003: LoggedInDevices.tsx Log out all (other devices) asks first, names the devices and focuses Cancel first", async () => {
  signOutOthersCalls.length = 0;
  const failures = await checkDestructiveConfirm({
    objectName: "Chrome on Android",
    mount: () => wrap(h(LoggedInDevices)),
    opener: () => screen.getByRole("button", { name: /^Log out all$/ }),
    open: async (btn) => { btn.focus(); await act(async () => { fireEvent.click(btn); }); },
  });
  await settle();
  assert.deepEqual(failures, [], failuresText("LoggedInDevices Log out all", failures));
  assert.deepEqual(signOutOthersCalls, [], "other devices are not signed out before the person confirms");
});
