import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, Fragment } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 03 BUCKET-029 / BUCKET-030: dragging a Court card onto Buckets.
 * The nav item spring-loads SpringLoadedBucketFlyout; the Court side panel
 * accepts drops and creates Buckets inline. The Bucket RPCs are recorded.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let buckets;
let addResult;
let addError;
const toasts = [];
const rpc = { add: [], create: [] };

mock.module("@tanstack/react-router", {
  namedExports: {
    Link: ({ to, children, onDragEnter, onDragOver, onDragLeave, className }) => h("a", { href: to, onDragEnter, onDragOver, onDragLeave, className }, children),
    useRouterState: () => "/",
  },
});
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work", setContext: () => {} }) } });
mock.module("@/features/buckets/use-buckets", { namedExports: { useBuckets: () => ({ buckets, isLoading: false }) } });
mock.module("@/features/things/rpc", {
  namedExports: {
    rpcAddToBucket: async (bucketId, thingId, listId) => { rpc.add.push([bucketId, thingId, listId]); if (addError) throw addError; return addResult; },
    rpcRemoveFromBucket: async () => {},
    rpcCreateBucket: async (name, context) => { rpc.create.push([name, context]); return { id: "nb" }; },
  },
});
mock.module("sonner", {
  namedExports: { toast: Object.assign((m) => toasts.push(["info", m]), { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]), info: (m) => toasts.push(["info", m]) }) },
});
mock.module("@/components/ui/dialog", {
  namedExports: {
    Dialog: ({ open, children }) => (open ? h(Fragment, null, children) : null),
    DialogContent: ({ children }) => h("div", { role: "dialog" }, children),
    DialogHeader: ({ children }) => h("div", null, children),
    DialogFooter: ({ children }) => h("div", null, children),
    DialogTitle: ({ children }) => h("h2", null, children),
  },
});

const { AppSidebar } = await import("@/components/layout/Sidebar");
const { CourtBucketsSidePanel } = await import("@/features/court/CourtBucketsSidePanel");

const THING = "application/katalist-thing";
const transfer = (payload, types = [THING]) => ({ types, dropEffect: "none", getData: (t) => (t === THING ? payload ?? "" : "") });

beforeEach(() => {
  buckets = [
    { id: "b1", name: "Q3 Research", thingCount: 1, color: "" },
    { id: "b2", name: "Home reno", thingCount: 2, color: "" },
  ];
  addResult = null;
  addError = null;
  toasts.length = 0;
  rpc.add.length = 0;
  rpc.create.length = 0;
});
afterEach(() => cleanup());

async function mount(node) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  let r;
  await act(async () => { r = render(h(QueryClientProvider, { client: qc }, node)); });
  return r;
}
const bucketsLink = () => screen.getByText("Buckets").closest("a");
const target = (name) => screen.getByText(name).closest("div.group");

async function openFlyout() {
  await act(async () => { fireEvent.dragEnter(bucketsLink(), { dataTransfer: transfer("{}") }); });
  await waitFor(() => assert.ok(screen.getByText("Drop card on a bucket to organize")));
}

test("BUCKET-029: dragging a card over the Buckets nav item spring-loads the flyout", async () => {
  await mount(h(AppSidebar));
  assert.equal(screen.queryByText("File into Bucket"), null);
  await openFlyout();
  assert.ok(screen.getByText("File into Bucket"));
  assert.ok(screen.getByText("2 Buckets"));
});

test("BUCKET-029: a drag that is not a Katalist card does not open the flyout", async () => {
  await mount(h(AppSidebar));
  await act(async () => { fireEvent.dragEnter(bucketsLink(), { dataTransfer: transfer(null, ["Files"]) }); });
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(screen.queryByText("File into Bucket"), null);
});

test("BUCKET-029: dropping on a Bucket adds the Thing and toasts Filed \"<title>\" into 📁 <bucket>", async () => {
  await mount(h(AppSidebar));
  await openFlyout();
  const el = target("Home reno");
  await act(async () => { fireEvent.dragEnter(el, { dataTransfer: transfer("{}") }); });
  assert.ok(screen.getByText("Drop here"), "the hovered Bucket is highlighted");
  await act(async () => { fireEvent.drop(el, { dataTransfer: transfer(JSON.stringify({ thingId: "t1", title: "Book venue" })) }); });
  await waitFor(() => assert.deepEqual(toasts.at(-1), ["ok", 'Filed "Book venue" into 📁 Home reno']));
  assert.deepEqual(rpc.add, [["b2", "t1", undefined]]);
  assert.equal(screen.queryByText("File into Bucket"), null, "the flyout closes on drop");
});

test("BUCKET-029: a malformed payload is ignored: no RPC and no toast", async () => {
  await mount(h(AppSidebar));
  await openFlyout();
  await act(async () => { fireEvent.drop(target("Q3 Research"), { dataTransfer: transfer("{not json") }); });
  await openFlyout();
  await act(async () => { fireEvent.drop(target("Q3 Research"), { dataTransfer: transfer(JSON.stringify({ thingId: "" })) }); });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(rpc.add.length, 0);
  assert.equal(toasts.length, 0);
});

test("BUCKET-029: leaving the flyout entirely closes it", async () => {
  await mount(h(AppSidebar));
  await openFlyout();
  const flyout = screen.getByText("File into Bucket").closest("div.fixed");
  await act(async () => { fireEvent.dragLeave(flyout, { relatedTarget: document.body }); });
  assert.equal(screen.queryByText("File into Bucket"), null);
});

test("BUCKET-029: a refused add from the flyout shows a readable error", async () => {
  addError = new Error("permission denied for table bucket_items");
  await mount(h(AppSidebar));
  await openFlyout();
  await act(async () => { fireEvent.drop(target("Q3 Research"), { dataTransfer: transfer(JSON.stringify({ thingId: "t1", title: "x" })) }); });
  await waitFor(() => assert.deepEqual(toasts.at(-1), ["error", "You don’t have permission to do that."]));
});

test("BUCKET-030: dropping a card already in the Bucket says it is already there", async () => {
  addResult = { message: "already in bucket" };
  await mount(h(CourtBucketsSidePanel, { onClose: () => {} }));
  await act(async () => { fireEvent.drop(target("Q3 Research"), { dataTransfer: transfer(JSON.stringify({ thingId: "t1", title: "Book venue" })) }); });
  await waitFor(() => assert.deepEqual(toasts.at(-1), ["info", '"Book venue" is already in 📁 Q3 Research']));
});

test("BUCKET-030: a new drop adds the Thing and confirms it", async () => {
  await mount(h(CourtBucketsSidePanel, { onClose: () => {} }));
  await act(async () => { fireEvent.drop(target("Home reno"), { dataTransfer: transfer(JSON.stringify({ thingId: "t1", title: "Book venue" })) }); });
  await waitFor(() => assert.deepEqual(toasts.at(-1), ["ok", 'Added "Book venue" to 📁 Home reno']));
  assert.deepEqual(rpc.add, [["b2", "t1", undefined]]);
});

test("BUCKET-030: creating a Bucket inline uses the active mode and toasts Created bucket \"<name>\"", async () => {
  await mount(h(CourtBucketsSidePanel, { onClose: () => {} }));
  fireEvent.click(screen.getByRole("button", { name: /New Bucket/ }));
  const input = screen.getByLabelText("Bucket Name");
  fireEvent.change(input, { target: { value: "  Launch  " } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create Bucket" })); });
  assert.deepEqual(rpc.create, [["Launch", "work"]]);
  assert.deepEqual(toasts.at(-1), ["ok", 'Created bucket "Launch"']);
  assert.equal(screen.queryByRole("dialog"), null);
});
