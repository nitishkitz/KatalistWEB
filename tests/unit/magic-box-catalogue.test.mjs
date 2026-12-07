import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 02 (Court and Things): web Magic Box Toss rows TOSS-004, 006,
 * 011, 012, 013, 015, 018, 019, 029, 030 and 031. Renders the REAL MagicBox
 * in live mode; Supabase RPCs, the interpretation endpoint, uploads and
 * toasts are scripted. Nothing leaves the process.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const calendar = { timezone: "Asia/Kolkata", workDays: [1, 2, 3, 4, 5, 6], workStart: 540, workEnd: 1110, offSaturdays: [], holidays: [], festivals: [], leave: [], homeStart: 420, homeEnd: 1320 };
const CANDIDATES = [
  { profileId: "ravi", actorId: "a-ravi", name: "Ravi Kumar", connected: true },
  { profileId: "sunil", actorId: "a-sunil", name: "Sunil Rao", connected: false },
];
const readyCtx = () => ({ ready: true, error: null, viewer: { profileId: "me", actorId: "a-me", name: "Deva Rao" }, candidates: CANDIDATES, calendar, holderCals: {}, dismissedCounts: {} });

const thing = (over) => ({ kind: "task", action: "", participants: [], assign_shape: "none", action_time: null, event_time: null, recurrence: null, pace: null, pace_phrase: null, activity_type: null, mode: "work", waits_on: null, tone_harsh: false, addresses_group: false, question: null, confidence: 0.9, ...over });
const READINGS = {
  "Renew the trade licence": { things: [thing({ action: "Renew the trade licence" })] },
  "Ravi send the price list": { things: [thing({ action: "send the price list", participants: [{ mention: "Ravi", role: "doer" }], assign_shape: "single" })] },
  "Sunil send the invoice": { things: [thing({ action: "send the invoice", participants: [{ mention: "Sunil", role: "doer" }], assign_shape: "single" })] },
  "tomorrow": { things: [thing({ action: "", action_time: { phrase: "tomorrow", day: "tomorrow", time: null, boundary: null, offset_days: null, said_weekday: null } })] },
  "Renew the licence and call the bank": { things: [thing({ action: "Renew the licence" }), thing({ action: "call the bank" })] },
};

let world;
const reset = () => {
  world = {
    ctx: readyCtx(),
    rpcCalls: [],
    commitError: null,
    commitThrows: null,
    replayed: false,
    commitSeq: 0,
    uploads: [],
    uploadFail: new Set(),
    existing: new Map(),
    bucketCalls: [],
    bucketFail: 0,
    toasts: [],
    interpretThrows: null,
  };
};
reset();

const recordToast = (kind) => (message, options) => {
  world.toasts.push({ kind, message: String(message), options });
  return world.toasts.length;
};
const toast = Object.assign(recordToast("default"), {
  success: recordToast("success"),
  error: recordToast("error"),
  warning: recordToast("warning"),
  info: recordToast("info"),
  message: recordToast("message"),
  loading: recordToast("loading"),
  dismiss: () => {},
  promise: () => {},
});
mock.module("sonner", { namedExports: { toast, Toaster: () => null } });

mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => ({ session: null, user: { id: "viewer" }, loading: false }),
    getStoredDemoSession: () => null,
    signInAsDemo() {},
    signOutAll: async () => {},
    DEMO_PERSONAS: [],
  },
});
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work", setContext: async () => {} }) } });
mock.module("@/features/lists/use-lists", { namedExports: { useLists: () => ({ lists: [{ id: "list-1", name: "Finance" }] }) } });
mock.module("@/features/buckets/use-buckets", { namedExports: { useBuckets: () => ({ buckets: [{ id: "bucket-1", name: "Ops" }] }) } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false } });

mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      rpc: async (fn, args) => {
        world.rpcCalls.push({ fn, args });
        if (fn === "coey_create_things") {
          if (world.commitThrows) throw world.commitThrows;
          if (world.commitError) return { data: null, error: world.commitError };
          world.commitSeq += 1;
          return {
            data: { replayed: world.replayed, things: args.p_items.map((_, index) => ({ index, thing_id: `thing-${world.commitSeq}-${index}`, group_id: null })) },
            error: null,
          };
        }
        return { data: null, error: null };
      },
      from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }),
      auth: { getSession: async () => ({ data: { session: null } }) },
    },
  },
});

// Keep the real dismissal writer (it calls record_check_dismissal on the mocked client); only the context read is scripted.
const realCoeyContext = await import("@/features/court/coey/use-coey-context");
mock.module("@/features/court/coey/use-coey-context", {
  namedExports: { ...realCoeyContext, useCoeyContext: () => world.ctx },
});

mock.module("@/features/things/rpc", {
  namedExports: {
    rpcCreateThing: async () => ({ id: "x" }),
    rpcAddToBucket: async (bucketId, thingId) => {
      world.bucketCalls.push([bucketId, thingId]);
      if (world.bucketFail > 0) {
        world.bucketFail -= 1;
        throw new Error("bucket link failed");
      }
    },
    isUuid: () => true,
  },
});
mock.module("@/features/thing-references/rpc", { namedExports: { rpcAddThingReferences: async () => {} } });
mock.module("@/features/court/MagicBoxAssistant", {
  namedExports: { MagicBoxAssistant: ({ question }) => h("section", { "aria-label": "Magic Box assistant" }, question) },
});
mock.module("@/lib/file-utils", {
  namedExports: {
    getClipboardFiles: () => [],
    detectFileType: () => "other", // useCourt (mounted by the composer since B10.2) imports it; decision T-16
    formatFileSize: () => "2 KB",
    processFileForUpload: async (file) => ({ id: `f-${file.name}`, name: file.name, type: "pdf", sizeLabel: "2 KB" }),
  },
});
mock.module("@/features/things/attachments", {
  namedExports: {
    uploadThingAttachment: async (thingId, file) => {
      world.uploads.push([thingId, file.name]);
      if (world.uploadFail.has(file.name)) throw new Error("upload failed");
      return { id: `att-${file.name}`, name: file.name, type: "pdf" };
    },
    fetchRealAttachments: async (ids) => new Map(ids.map((id) => [id, world.existing.get(id) ?? []])),
    signThingAttachmentPaths: async () => [], // imported by the Court read path the composer now mounts (T-16)
  },
});
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async (url, init) => {
      if (world.interpretThrows) throw world.interpretThrows;
      const body = JSON.parse(init.body);
      const base = { schema_version: body.schema_version, request_id: body.request_id, draft_revision: body.draft_revision, latency_ms: 200 };
      if (body.text.length > 1200) return new Response(JSON.stringify({ ok: false, ...base, reason: "too_long" }), { status: 200 });
      const reading = READINGS[body.text] ?? { things: [thing({ action: body.text })] };
      return new Response(JSON.stringify({ ok: true, ...base, interpretation: { forwarded: Boolean(reading.forwarded), gibberish: false, things: reading.things } }), { status: 200 });
    },
  },
});

const { MagicBox } = await import("@/features/court/MagicBox");

const settle = (ms = 560) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });

let mounted = null;
function mount(props = {}) {
  const qc = newClient();
  const ui = render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(MagicBox, props))));
  mounted = { ui, qc };
  return ui;
}
const box = (ui) => ui.getByLabelText("Magic Box");
const tossButton = (ui) => ui.getByRole("button", { name: "Toss Thing" });
const type = (ui, value) => act(async () => fireEvent.change(box(ui), { target: { value, selectionStart: value.length } }));
const toss = async (ui) => {
  await act(async () => fireEvent.click(tossButton(ui)));
  await settle();
};
const pickFiles = async (ui, names) => {
  const input = ui.container.querySelector('input[type="file"]');
  const files = names.map((name) => new File(["%PDF-1.4"], name, { type: "application/pdf" }));
  await act(async () => fireEvent.change(input, { target: { files } }));
  await settle(50);
};
const commits = () => world.rpcCalls.filter((c) => c.fn === "coey_create_things");
const toastsOf = (kind) => world.toasts.filter((t) => t.kind === kind).map((t) => t.message);

beforeEach(reset);
afterEach(() => {
  cleanup();
  mounted?.qc.clear();
  mounted = null;
});

/* TOSS-004 */

test("TOSS-004: empty or whitespace input with no file or reference cannot be tossed", async () => {
  const ui = mount();
  assert.equal(tossButton(ui).disabled, true);
  await type(ui, "   ");
  assert.equal(tossButton(ui).disabled, true);
  await act(async () => fireEvent.click(tossButton(ui)));
  await settle(100);
  assert.equal(commits().length, 0);
});

test("TOSS-004: a file-only toss creates \"Attachment: <name>\" and uploads the file to it", async () => {
  const ui = mount();
  await pickFiles(ui, ["report.pdf"]);
  assert.equal(tossButton(ui).disabled, false, "a file alone makes the Toss available");
  await toss(ui);
  assert.equal(commits().length, 1);
  const [item] = commits()[0].args.p_items;
  assert.equal(item.title, "Attachment: report.pdf");
  assert.deepEqual(world.uploads, [["thing-1-0", "report.pdf"]]);
});

/* TOSS-006 (web) */

test("TOSS-006: an over-long text says \"That’s longer than Coey can read at once.\"", async () => {
  const ui = mount();
  await type(ui, "Plan the launch ".repeat(100));
  await settle();
  assert.ok(ui.container.textContent.includes("That’s longer than Coey can read at once."));
});

/* TOSS-011 */

test("TOSS-011: a 42501 refusal says the person must accept first, and the draft is kept", async () => {
  world.commitError = { code: "42501", message: "holder is not connected" };
  const ui = mount();
  await type(ui, "Ravi send the price list");
  await settle();
  await toss(ui);
  assert.equal(commits().length, 1);
  assert.ok(toastsOf("error").includes("That person needs to accept your connection request first. Your draft is kept."), `got ${JSON.stringify(world.toasts)}`);
  assert.equal(box(ui).value, "Ravi send the price list");
});

/* TOSS-012 */

test("TOSS-012: the Connect fix sends send_contact_request and says \"Request sent to <first>…\"", async () => {
  const ui = mount();
  await type(ui, "Sunil send the invoice");
  await settle();
  const question = ui.getByLabelText("Magic Box clarification");
  assert.ok(question.textContent.includes("aren't connected yet"), question.textContent);
  await act(async () => fireEvent.click(ui.getByLabelText(/Send Sunil Rao a request/)));
  await act(async () => fireEvent.click(ui.getByRole("button", { name: "Continue" })));
  await settle(50);
  assert.deepEqual(world.rpcCalls.filter((c) => c.fn === "send_contact_request").map((c) => c.args), [{ p_addressee_profile_id: "sunil" }]);
  assert.ok(toastsOf("success").some((m) => m.startsWith("Request sent to Sunil.")), `got ${JSON.stringify(world.toasts)}`);
  assert.equal(commits().length, 0, "connecting never creates the Thing by itself");
});

test("TOSS-012: dismissing a check (Toss anyway) calls record_check_dismissal", async () => {
  const ui = mount();
  await type(ui, "tomorrow");
  await settle();
  assert.ok(ui.getByLabelText("Magic Box clarification").textContent.includes("What should happen tomorrow?"));
  await act(async () => fireEvent.click(ui.getByLabelText(/Toss anyway/)));
  await act(async () => fireEvent.click(ui.getByRole("button", { name: "Continue" })));
  await settle(50);
  assert.deepEqual(world.rpcCalls.filter((c) => c.fn === "record_check_dismissal").map((c) => c.args), [{ p_check_id: "V1.1" }]);
});

/* TOSS-013 (web) */

test("TOSS-013: a refused commit says \"Couldn’t save that. Your draft is kept — try again.\" and a retry reuses the key", async () => {
  world.commitError = { code: "P0001", message: "refused" };
  const ui = mount();
  await type(ui, "Renew the trade licence");
  await settle();
  await toss(ui);
  assert.ok(toastsOf("error").includes("Couldn’t save that. Your draft is kept — try again."), `got ${JSON.stringify(world.toasts)}`);
  assert.equal(box(ui).value, "Renew the trade licence", "the draft stays");
  const firstKey = commits()[0].args.p_idempotency_key;
  assert.ok(firstKey);

  world.commitError = null;
  await toss(ui);
  assert.equal(commits().length, 2);
  assert.equal(commits()[1].args.p_idempotency_key, firstKey, "the retry is idempotent: same key as the refused attempt");
});

/* TOSS-015 */

test("TOSS-015: with the browser offline, tossing shows an error toast and keeps the draft", async () => {
  const ui = mount();
  await type(ui, "Renew the trade licence");
  await settle();
  const original = Object.getOwnPropertyDescriptor(globalThis.navigator, "onLine");
  Object.defineProperty(globalThis.navigator, "onLine", { value: false, configurable: true });
  world.interpretThrows = new TypeError("Failed to fetch");
  world.commitThrows = new TypeError("Failed to fetch");
  try {
    await toss(ui);
    assert.ok(toastsOf("error").length >= 1, `an error toast must show (got ${JSON.stringify(world.toasts)})`);
    assert.equal(box(ui).value, "Renew the trade licence");
  } finally {
    if (original) Object.defineProperty(globalThis.navigator, "onLine", original);
    else delete globalThis.navigator.onLine;
  }
});

/* TOSS-018 */

test("TOSS-018: a failed upload after the Thing exists says the file could not be uploaded", async () => {
  world.uploadFail.add("b.pdf");
  const ui = mount();
  await type(ui, "Renew the trade licence");
  await settle();
  await pickFiles(ui, ["a.pdf", "b.pdf"]);
  await toss(ui);
  assert.equal(commits().length, 1);
  assert.ok(toastsOf("warning").includes("Saved, but “b.pdf” could not be uploaded. Open the Thing to attach again."), `got ${JSON.stringify(world.toasts)}`);
});

test("TOSS-018: a replayed commit uploads only the files the Thing does not have yet", async () => {
  world.replayed = true;
  world.existing.set("thing-1-0", [{ name: "a.pdf" }]);
  const ui = mount();
  await type(ui, "Renew the trade licence");
  await settle();
  await pickFiles(ui, ["a.pdf", "b.pdf"]);
  await toss(ui);
  assert.deepEqual(world.uploads, [["thing-1-0", "b.pdf"]]);
});

/* TOSS-019 */

test("TOSS-019: with a Bucket destination, add_to_bucket links each new Thing", async () => {
  const ui = mount({ bucketId: "bucket-1" });
  await type(ui, "Renew the trade licence");
  await settle();
  await toss(ui);
  assert.equal(commits().length, 1);
  assert.deepEqual(world.bucketCalls, [["bucket-1", "thing-1-0"]]);
});

test("TOSS-019: a failed bucket link says \"Saved, but it could not be added to the bucket.\" with a working Retry", async () => {
  world.bucketFail = 1;
  const ui = mount({ bucketId: "bucket-1" });
  await type(ui, "Renew the trade licence");
  await settle();
  await toss(ui);
  const warning = world.toasts.find((t) => t.kind === "warning" && t.message === "Saved, but it could not be added to the bucket.");
  assert.ok(warning, `got ${JSON.stringify(world.toasts.map((t) => t.message))}`);
  assert.match(warning.options?.action?.label ?? "", /Retry/);
  await act(async () => { warning.options.action.onClick(); await new Promise((r) => setTimeout(r, 20)); });
  assert.deepEqual(world.bucketCalls, [["bucket-1", "thing-1-0"], ["bucket-1", "thing-1-0"]]);
  assert.ok(toastsOf("success").includes("Added to the bucket."));
});

/* TOSS-029 (web) */

test("TOSS-029: when connections fail to load, Toss says \"Couldn’t load your connections. Try again in a moment.\"", async () => {
  world.ctx = { ready: false, error: new Error("people read failed"), viewer: null, candidates: [], calendar, holderCals: {}, dismissedCounts: {} };
  const ui = mount();
  await type(ui, "Renew the trade licence");
  await settle();
  await toss(ui);
  assert.equal(commits().length, 0);
  assert.ok(toastsOf("error").includes("Couldn’t load your connections. Try again in a moment."), `got ${JSON.stringify(world.toasts)}`);
  assert.equal(box(ui).value, "Renew the trade licence");
});

/* TOSS-030 (web) */

test("TOSS-030: the box is labelled \"Magic Box\"", () => {
  const ui = mount();
  assert.equal(box(ui).tagName, "TEXTAREA");
});

// A bare "/" reads as arithmetic, so each trigger carries the first letter of a match.
for (const [typed, label] of [["@R", "Assign to Person"], ["#F", "Add to List"], ["/O", "Add to Bucket"]]) {
  test(`TOSS-030: typing ${typed} shows the "${label}" listbox wired to the box`, async () => {
    const ui = mount();
    await type(ui, typed);
    const listbox = ui.getByRole("listbox", { name: label });
    assert.equal(box(ui).getAttribute("role"), "combobox");
    assert.equal(box(ui).getAttribute("aria-expanded"), "true");
    assert.equal(box(ui).getAttribute("aria-controls"), listbox.id);
  });
}

/* TOSS-031 */

test("TOSS-031: one Toss that makes several Things uploads each file once, not to every Thing", async () => {
  const ui = mount();
  await type(ui, "Renew the licence and call the bank");
  await settle();
  const question = ui.queryByLabelText("Magic Box clarification");
  if (question) {
    await act(async () => fireEvent.click(ui.getByLabelText(/Make 2 Things/)));
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Continue" })));
    await settle(50);
  }
  await pickFiles(ui, ["contract.pdf"]);
  await toss(ui);
  assert.equal(commits().length, 1);
  assert.equal(commits()[0].args.p_items.length, 2, "the Toss creates two Things");
  assert.equal(world.uploads.length, 1, `contract.pdf must be uploaded once (got ${JSON.stringify(world.uploads)})`);
});
