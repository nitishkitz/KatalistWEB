import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 02 (Court and Things), LANE-011 (drop a card on a Bucket in
 * the desktop side panel) and LANE-012 (create a Bucket there; the close
 * control). Renders the real CourtBucketsSidePanel; the Bucket list, the
 * rpc layer, toasts and the router Link are mocked.
 */

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const toastCalls = [];
const rec = (kind) => (...args) => toastCalls.push({ kind, args });
mock.module("sonner", {
  namedExports: {
    toast: Object.assign(rec("default"), { success: rec("success"), error: rec("error"), info: rec("info") }),
  },
});

const rpcCalls = [];
let addImpl = async () => ({ ok: true });
let createImpl = async () => ({ id: "bucket-new" });
mock.module("@/features/things/rpc", {
  namedExports: {
    rpcAddToBucket: async (...args) => {
      rpcCalls.push(["add_to_bucket", ...args]);
      return addImpl(...args);
    },
    rpcCreateBucket: async (...args) => {
      rpcCalls.push(["create_bucket", ...args]);
      return createImpl(...args);
    },
  },
});

let buckets = [];
mock.module("@/features/buckets/use-buckets", {
  namedExports: { useBuckets: () => ({ buckets, isLoading: false }) },
});
mock.module("@/features/context/use-app-context", {
  namedExports: { useAppContext: () => ({ context: "work", setContext: () => {} }) },
});
mock.module("@tanstack/react-router", {
  namedExports: { Link: ({ children, to }) => h("a", { href: to }, children) },
});

const { CourtBucketsSidePanel } = await import("@/features/court/CourtBucketsSidePanel");

function renderPanel(onClose = () => {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(h(QueryClientProvider, { client: qc }, h(CourtBucketsSidePanel, { onClose })));
}

function dropOn(node, payload) {
  const raw = JSON.stringify(payload);
  const event = new window.Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      types: ["application/katalist-thing", "text/plain"],
      getData: (type) => (type === "application/katalist-thing" ? raw : ""),
    },
  });
  node.dispatchEvent(event);
}

function bucketRow(name) {
  const label = screen.getByText(name);
  const row = label.closest("div.group");
  assert.ok(row, `drop target for ${name}`);
  return row;
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const toastsOf = (kind) => toastCalls.filter((c) => c.kind === kind).map((c) => c.args[0]);

beforeEach(() => {
  toastCalls.length = 0;
  rpcCalls.length = 0;
  addImpl = async () => ({ ok: true });
  createImpl = async () => ({ id: "bucket-new" });
  buckets = [
    { id: "bucket-1", name: "Annual Day", thingCount: 2, color: null },
    { id: "bucket-2", name: "Audit", thingCount: 1, color: null },
  ];
});

afterEach(() => cleanup());

test("LANE-011: dropping a card on a Bucket calls add_to_bucket and shows success", async () => {
  let closed = 0;
  renderPanel(() => (closed += 1));

  await act(async () => dropOn(bucketRow("Annual Day"), { thingId: "thing-a", title: "Book the venue" }));
  await flush();

  assert.deepEqual(rpcCalls, [["add_to_bucket", "bucket-1", "thing-a"]]);
  assert.deepEqual(toastsOf("success"), ['Added "Book the venue" to 📁 Annual Day']);
  assert.equal(closed, 1, "the panel closes after a drop");
});

test("LANE-011: dropping a card already in that Bucket says it is already there", async () => {
  addImpl = async () => ({ alreadyExists: true });
  renderPanel();

  await act(async () => dropOn(bucketRow("Audit"), { thingId: "thing-a", title: "Book the venue" }));
  await flush();

  assert.deepEqual(toastsOf("info"), ['"Book the venue" is already in 📁 Audit']);
  assert.equal(toastsOf("success").length, 0);
});

test("LANE-011: a server refusal on drop shows the server error and no success", async () => {
  addImpl = async () => {
    throw Object.assign(new Error("You can only add Things you can see."), { code: "42501" });
  };
  let closed = 0;
  renderPanel(() => (closed += 1));

  await act(async () => dropOn(bucketRow("Annual Day"), { thingId: "thing-a", title: "Book the venue" }));
  await flush();

  assert.equal(toastsOf("error").length, 1);
  assert.equal(toastsOf("success").length, 0);
  assert.equal(closed, 1);
});

test("LANE-012: creating a Bucket in the side panel calls create_bucket and toasts Created bucket \"<name>\"", async () => {
  renderPanel();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: /New Bucket/ })));
  const input = await screen.findByLabelText("Bucket Name");
  await act(async () => fireEvent.change(input, { target: { value: "  Launch prep  " } }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create Bucket" })));
  await flush();

  assert.deepEqual(rpcCalls, [["create_bucket", "Launch prep", "work"]]);
  assert.deepEqual(toastsOf("success"), ['Created bucket "Launch prep"']);
  assert.ok(screen.queryByLabelText("Bucket Name") === null, "the dialog closes after creating");
});

test("LANE-012: \"Close Buckets panel\" calls onClose", async () => {
  let closed = 0;
  renderPanel(() => (closed += 1));

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Close Buckets panel" })));
  assert.equal(closed, 1);
});
