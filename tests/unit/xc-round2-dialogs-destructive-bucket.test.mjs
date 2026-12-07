import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h, Fragment, act } from "react";
import { cleanup, fireEvent, screen } from "@testing-library/react";

/**
 * Catalogue 07 XC-DLG-003, Bucket delete in src/routes/buckets.$bucketId.tsx:
 * the confirmation names the Bucket being deleted and puts initial focus on
 * Cancel. The real page and the real Radix Dialog render; Bucket hooks are
 * scripted and the header menu is a flat stand-in (it is not under test).
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement ??= window.HTMLFormElement;
globalThis.Node ??= window.Node;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
afterEach(() => cleanup());

const calls = { deleteBucket: 0 };
mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => ({ ...opts, useParams: () => ({ bucketId: "b1" }) }),
    Link: ({ children, className }) => h("a", { className }, children),
    useNavigate: () => () => {},
  },
});
mock.module("@/components/layout/AppShell", { namedExports: { AppShell: ({ title, children }) => h("main", null, title ? h("h1", null, title) : null, children) } });
mock.module("@/features/catchup/ThingStatusCapsule", { namedExports: { ThingStatusCapsule: () => null } });
mock.module("@/features/court/use-court", { namedExports: { useCourt: () => ({ myActorId: "me" }) } });
mock.module("@/features/court/CourtDetailModal", { namedExports: { CourtDetailModal: () => null } });
mock.module("@/features/buckets/BucketNotesWorkspace", { namedExports: { BucketNotesWorkspace: () => null } });
mock.module("@/components/katalist/ScreenSkeletons", { namedExports: { ListDetailSkeleton: () => h("div"), Shimmer: () => h("span") } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
mock.module("@/features/buckets/use-buckets", {
  namedExports: {
    useBucket: () => ({
      bucket: { id: "b1", name: "Q3 Research", context: "work" }, isLoading: false, error: null,
      rename: { mutateAsync: async () => {} }, remove: { mutateAsync: async () => { calls.deleteBucket++; } }, refetch: async () => {},
    }),
  },
});
mock.module("@/features/buckets/use-bucket-notes", { namedExports: { useBucketNotes: () => ({ notes: [] }) } });
mock.module("@/features/buckets/use-bucket-items", {
  namedExports: {
    useBucketItems: () => ({ items: [], isLoading: false, error: null, add: { mutateAsync: async () => {} }, remove: { mutateAsync: async () => {} }, refetch: async () => {} }),
    useAccessibleThings: () => [],
    useAccessibleLists: () => [],
  },
});
mock.module("sonner", { namedExports: { toast: Object.assign(() => {}, { success: () => {}, error: () => {}, info: () => {} }) } });
mock.module("@/components/ui/dropdown-menu", {
  namedExports: {
    DropdownMenu: ({ children }) => h(Fragment, null, children),
    DropdownMenuTrigger: ({ children }) => h(Fragment, null, children),
    DropdownMenuContent: ({ children }) => h("div", { role: "menu" }, children),
    DropdownMenuItem: ({ children, onSelect }) => h("button", { type: "button", role: "menuitem", onClick: () => onSelect?.() }, children),
    DropdownMenuSeparator: () => null,
    DropdownMenuLabel: ({ children }) => h("div", null, children),
  },
});

const { checkDestructiveConfirm } = await import("../support/xc-dialog-a11y.mjs");
const { Route } = await import("@/routes/buckets.$bucketId");
const Page = Route.component;

test("XC-DLG-003: Bucket delete (buckets.$bucketId.tsx) names the Bucket being deleted and focuses Cancel first", async () => {
  const failures = await checkDestructiveConfirm({
    objectName: "Q3 Research",
    mount: () => h(Page),
    opener: () => screen.getByRole("menuitem", { name: /Delete Bucket/ }),
    open: async (item) => { item.focus(); await act(async () => { fireEvent.click(item); }); },
  });
  assert.deepEqual(failures, [], `Bucket delete:\n  ${failures.join("\n  ")}`);
  assert.equal(calls.deleteBucket, 0, "nothing is deleted before the person confirms");
});
