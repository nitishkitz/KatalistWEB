import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, createContext, createRef } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 03 §4 (web List chat), the layer the earlier panel test does not
 * reach: the REAL useListMessages hook and chat-operations store behind the
 * REAL ListChatPanel, against a scripted Supabase client. Covers offline
 * sends (CHAT-009), staged-attachment clean-up (CHAT-014), Thing references
 * (CHAT-017), choosing a search result (CHAT-027) and an expired session
 * (CHAT-046). No request leaves the process.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ME = "11111111-1111-4111-8111-111111111111";
const ASHA = "22222222-2222-4222-8222-222222222222";
const thingId = (n) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const OFFLINE = { message: "TypeError: Failed to fetch", details: "", hint: "", code: "" };

let sessionUser;
const net = {};
const navigations = [];
const toasts = [];
const notifyPosts = [];

function resetNet() {
  net.serverRows = [];
  net.inserts = [];
  net.recoverReads = 0;
  net.uploads = [];
  net.removed = [];
  net.insert = (row) => {
    net.serverRows = [serverRow(row), ...net.serverRows];
    return { error: null };
  };
  net.recover = () => ({ data: null, error: null });
}

function serverRow(row) {
  return {
    id: row.id, body: row.body, created_at: new Date().toISOString(), author_profile_id: row.author_profile_id,
    kind: row.kind, attachment: row.attachment, pinned_at: null, mentioned_profile_ids: row.mentioned_profile_ids ?? [],
    thing_reference_ids: row.thing_reference_ids ?? [],
  };
}

function builder(table) {
  const st = { table, op: "select", payload: null };
  const run = async () => {
    if (st.op === "insert") {
      net.inserts.push(st.payload);
      return net.insert(st.payload);
    }
    if (table === "list_messages") return { data: net.serverRows, error: null };
    return { data: [], error: null };
  };
  const node = new Proxy({}, {
    get(_target, prop) {
      if (prop === "then") return (resolve, reject) => run().then(resolve, reject);
      if (prop === "insert") return (row) => { st.op = "insert"; st.payload = row; return node; };
      if (prop === "maybeSingle" || prop === "single") {
        return async () => {
          if (table === "list_messages") { net.recoverReads++; return net.recover(st); }
          return { data: null, error: null };
        };
      }
      return () => node;
    },
  });
  return node;
}

const channel = { on: () => channel, subscribe: () => channel, unsubscribe: async () => {} };
mock.module("@/integrations/supabase/client", {
  namedExports: {
    supabase: {
      from: (table) => builder(table),
      rpc: async () => ({ data: null, error: null }),
      channel: () => channel,
      removeChannel: async () => {},
      storage: {
        from: (bucket) => ({
          upload: async (key, file) => { net.uploads.push([bucket, key, file.name]); return { data: { path: key }, error: null }; },
          remove: async (keys) => { for (const key of keys) net.removed.push([bucket, key]); return { data: [], error: null }; },
          createSignedUrl: async (key) => ({ data: { signedUrl: `https://signed.local/${key}` }, error: null }),
        }),
      },
    },
  },
});
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => ({ user: sessionUser, session: sessionUser ? { access_token: "token", user: sessionUser } : null }),
    DEMO_PERSONAS: [],
    getStoredDemoSession: () => null,
  },
});
mock.module("@/features/people/directory", {
  namedExports: {
    getProfileIdentities: async () => [
      { id: ASHA, display_name: "Asha", avatar_url: null },
      { id: ME, display_name: "Me", avatar_url: null },
    ],
    fetchProfileIdentities: async () => [],
    fetchProfileIdentitiesByIds: async () => [],
    matchProfile: () => null,
    matchAvatarByName: () => null,
    useAvatarUrl: () => null,
    useProfileDirectory: () => [],
    useProfileDirectoryQuery: () => ({ data: [] }),
    ProfileDirectoryContext: createContext([]),
    DEFAULT_AVATARS: {},
  },
});
mock.module("@/features/hub/use-conversations", {
  namedExports: { useConversation: () => ({ conversation: { others: [] } }) },
});
mock.module("@/features/mentions/use-chat-mention-people", { namedExports: { useChatMentionPeople: () => [] } });
// The card itself reads the Thing; the tile contract under test is "opening it opens that Thing".
mock.module("@/features/thing-references/lazy-card", {
  namedExports: {
    LazyCompactThingReferenceCard: ({ thingId: id, onOpen, onRemove }) =>
      h("span", null,
        h("button", { type: "button", onClick: () => onOpen?.(id) }, `Open Thing ${id}`),
        onRemove ? h("button", { type: "button", onClick: () => onRemove(id) }, `Remove Thing ${id}`) : null),
  },
});
mock.module("@tanstack/react-router", {
  namedExports: {
    useRouter: () => ({ navigate: async (to) => { navigations.push(to); } }),
    useNavigate: () => async (to) => { navigations.push(to); },
    useRouterState: () => "",
    Link: ({ children, ...rest }) => h("a", rest, children),
    createFileRoute: () => (opts) => opts,
  },
});
mock.module("sonner", {
  namedExports: {
    toast: Object.assign((m) => toasts.push(["info", m]), {
      success: (m) => toasts.push(["ok", m]),
      error: (m) => toasts.push(["error", m]),
      info: (m) => toasts.push(["info", m]),
    }),
  },
});

globalThis.fetch = async (url, init) => {
  notifyPosts.push([String(url), init?.body]);
  return new Response("{}", { status: 200 });
};

const { InteractionBlockerProvider } = await import("@/components/katalist/InteractionBlockerProvider");
const { ListChatPanel } = await import("@/features/lists/ListChatPanel");

let listId;
let qc;
beforeEach(() => {
  resetNet();
  sessionUser = { id: ME, email: "me@example.test", user_metadata: { display_name: "Me" }, app_metadata: {} };
  navigations.length = 0;
  toasts.length = 0;
  notifyPosts.length = 0;
  listId = crypto.randomUUID();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
});
afterEach(() => cleanup());

async function mount(props = {}) {
  let r;
  await act(async () => {
    r = render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(ListChatPanel, { listId, ...props }))));
  });
  return r;
}
const composer = () => screen.getByRole("combobox", { name: "Message" });
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function send(text) {
  await act(async () => { fireEvent.change(composer(), { target: { value: text } }); });
  await act(async () => { fireEvent.submit(composer().closest("form")); });
}
async function pasteIntoComposer(text) {
  await act(async () => {
    fireEvent.paste(composer(), { clipboardData: { files: [], getData: () => text } });
  });
}
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}
const feedText = () => document.querySelector(".overflow-y-auto")?.textContent ?? "";

// ── CHAT-009: offline send ──────────────────────────────────────────────────
test("CHAT-009: offline, a sent message shows Sending…, then stays in the chat as Couldn't send. with Retry and Remove", async () => {
  const gate = deferred();
  net.insert = () => gate.promise;
  net.recover = () => ({ data: null, error: OFFLINE });
  await mount();
  await send("Hello while offline");
  await waitFor(() => assert.ok(screen.getByText("Sending…")));
  assert.match(feedText(), /Hello while offline/);
  await act(async () => { gate.resolve({ error: OFFLINE }); });
  await waitFor(() => assert.ok(screen.getByText("Couldn't send.")));
  assert.match(feedText(), /Hello while offline/, "the failed message is kept in the timeline");
  assert.ok(screen.getByRole("button", { name: "Retry" }));
  assert.ok(screen.getByRole("button", { name: "Remove" }));
});

test("CHAT-009: after reconnect, Retry delivers the same message once (same id, no duplicate)", async () => {
  net.insert = () => ({ error: OFFLINE });
  net.recover = () => ({ data: null, error: OFFLINE });
  await mount();
  await send("Queued hello");
  await waitFor(() => assert.ok(screen.getByText("Couldn't send.")));
  resetNetKeepInserts();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry" })); });
  await waitFor(() => assert.equal(screen.queryByText("Couldn't send."), null));
  assert.equal(net.inserts.length, 2, "one failed attempt and one retry");
  assert.equal(net.inserts[0].id, net.inserts[1].id, "the retry reuses the message id");
  await settle();
  assert.equal((feedText().match(/Queued hello/g) ?? []).length, 1, "the message shows once");
});

function resetNetKeepInserts() {
  net.insert = (row) => {
    net.serverRows = [serverRow(row), ...net.serverRows];
    return { error: null };
  };
  net.recover = () => ({ data: null, error: null });
}

test("CHAT-009: two messages written offline stay in the order they were written and retry in that order", async () => {
  net.insert = () => ({ error: OFFLINE });
  net.recover = () => ({ data: null, error: OFFLINE });
  await mount();
  await send("first offline");
  await waitFor(() => assert.ok(screen.getByText("Couldn't send.")));
  await send("second offline");
  await waitFor(() => assert.equal(screen.getAllByText("Couldn't send.").length, 2));
  const text = feedText();
  assert.ok(text.indexOf("first offline") < text.indexOf("second offline"), "first is above second");
  resetNetKeepInserts();
  const before = net.inserts.length;
  const retries = screen.getAllByRole("button", { name: "Retry" });
  await act(async () => { fireEvent.click(retries[0]); });
  await waitFor(() => assert.equal(screen.getAllByText("Couldn't send.").length, 1));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry" })); });
  await waitFor(() => assert.equal(screen.queryByText("Couldn't send."), null));
  assert.deepEqual(net.inserts.slice(before).map((r) => r.body), ["first offline", "second offline"]);
});

// ── CHAT-046: expired session ───────────────────────────────────────────────
const EXPIRED = { message: "JWT expired", code: "PGRST301", details: null, hint: null, status: 401 };

test("CHAT-046: an expired session ends the send as Couldn't send. and does not retry by itself", async () => {
  net.insert = () => ({ error: EXPIRED });
  net.recover = () => ({ data: null, error: EXPIRED });
  await mount();
  await send("after expiry");
  await waitFor(() => assert.ok(screen.getByText("Couldn't send.")));
  await settle(400);
  assert.equal(net.inserts.length, 1, "no silent automatic retry");
  assert.ok(screen.getByText("Couldn't send."), "it stays failed");
});

test("CHAT-046: an expired session tells the user to sign in again", async () => {
  net.insert = () => ({ error: EXPIRED });
  net.recover = () => ({ data: null, error: EXPIRED });
  await mount();
  await send("after expiry");
  await waitFor(() => assert.ok(screen.getByText("Couldn't send.")));
  const errors = toasts.filter(([kind]) => kind === "error").map(([, m]) => m);
  assert.ok(errors.length > 0, "an error is shown");
  assert.match(errors.at(-1), /sign in/i, `expected a sign-in prompt, got "${errors.at(-1)}"`);
});

test("CHAT-046: with no signed-in user, Send says Sign in to chat., writes nothing and keeps the typed text", async () => {
  sessionUser = null;
  await mount();
  await send("signed out text");
  await settle();
  assert.equal(net.inserts.length, 0);
  assert.deepEqual(toasts.filter(([k]) => k === "error").at(-1), ["error", "Sign in to chat."]);
  const kept = composer().value === "signed out text" || /signed out text/.test(feedText());
  assert.ok(kept, "the typed message is not silently lost");
});

// ── CHAT-014: staged attachment clean-up ────────────────────────────────────
async function stageFile(name = "brief.pdf") {
  const file = new File(["x"], name, { type: "application/pdf" });
  await act(async () => { fireEvent.change(document.querySelector("input[type=file]"), { target: { files: [file] } }); });
  await waitFor(() => assert.ok(screen.getByText(`${name} ready to send`)));
  return net.uploads.at(-1)[1];
}

test("CHAT-014: removing a staged attachment deletes the uploaded object from list-chat", async () => {
  await mount();
  const key = await stageFile();
  assert.match(key, new RegExp(`^${listId}/${ME}/`), "uploaded under <listId>/<authorId>/");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove attachment" })); });
  await settle();
  assert.equal(screen.queryByText("brief.pdf ready to send"), null);
  assert.deepEqual(net.removed, [["list-chat", key]], "the orphaned object is deleted");
});

test("CHAT-014: leaving the chat with a staged attachment deletes the uploaded object", async () => {
  const r = await mount();
  const key = await stageFile("left.pdf");
  await act(async () => { r.unmount(); });
  await settle();
  assert.deepEqual(net.removed, [["list-chat", key]], "the staged object does not stay orphaned");
});

test("CHAT-014: sending a staged attachment keeps the object (only the message references it)", async () => {
  await mount();
  const key = await stageFile("keep.pdf");
  await act(async () => { fireEvent.submit(composer().closest("form")); });
  await waitFor(() => assert.equal(net.inserts.length, 1));
  assert.equal(net.inserts[0].attachment.key, key);
  await settle();
  assert.deepEqual(net.removed, [], "a sent attachment is never deleted");
});

// ── CHAT-017: Thing references ──────────────────────────────────────────────
const permalink = (id) => `http://localhost/?thing=${id}`;

test("CHAT-017: Things pasted into the composer are staged and sent as thing_reference_ids, in order", async () => {
  await mount();
  await pasteIntoComposer([permalink(thingId(1)), permalink(thingId(2))].join("\n"));
  assert.ok(screen.getByRole("button", { name: `Open Thing ${thingId(1)}` }), "staged in the tray");
  assert.ok(screen.getByRole("button", { name: `Open Thing ${thingId(2)}` }));
  assert.equal(screen.getByRole("button", { name: "Send message" }).disabled, false, "references alone can be sent");
  await act(async () => { fireEvent.submit(composer().closest("form")); });
  await waitFor(() => assert.equal(net.inserts.length, 1));
  assert.deepEqual(net.inserts[0].thing_reference_ids, [thingId(1), thingId(2)]);
  assert.deepEqual(net.inserts[0].mentioned_profile_ids, [], "a Thing reference notifies no one");
});

test("CHAT-017: the composer refuses a duplicate Thing and stops at 10", async () => {
  await mount();
  await pasteIntoComposer(permalink(thingId(1)));
  await pasteIntoComposer(permalink(thingId(1)));
  assert.deepEqual(toasts.at(-1), ["info", "That Thing is already added."]);
  await pasteIntoComposer(Array.from({ length: 6 }, (_, i) => permalink(thingId(10 + i))).join("\n"));
  await pasteIntoComposer(Array.from({ length: 6 }, (_, i) => permalink(thingId(20 + i))).join("\n"));
  assert.deepEqual(toasts.at(-1), ["error", "Up to 10 Things can be added."]);
  assert.equal(screen.getAllByRole("button", { name: /^Open Thing / }).length, 10);
  await act(async () => { fireEvent.submit(composer().closest("form")); });
  await waitFor(() => assert.equal(net.inserts.length, 1));
  assert.equal(net.inserts[0].thing_reference_ids.length, 10);
  assert.equal(new Set(net.inserts[0].thing_reference_ids).size, 10);
});

test("CHAT-017: a Thing tile on a stored message opens that Thing", async () => {
  net.serverRows = [{
    id: crypto.randomUUID(), body: "see this", created_at: "2026-12-07T10:00:00Z", author_profile_id: ASHA,
    kind: "message", attachment: null, pinned_at: null, mentioned_profile_ids: [], thing_reference_ids: [thingId(7)],
  }];
  await mount();
  const tile = await waitFor(() => screen.getByRole("button", { name: `Open Thing ${thingId(7)}` }));
  await act(async () => { fireEvent.click(tile); });
  assert.deepEqual(navigations, [{ to: "/", search: { thing: thingId(7) } }], "web opens the Thing permalink /?thing=<id>");
});

test("CHAT-017: a server refusal (Referenced Thing not found) ends the message as failed with the reason", async () => {
  net.insert = () => ({ error: { code: "P0001", message: "Referenced Thing not found", details: null, hint: null } });
  await mount();
  await pasteIntoComposer(permalink(thingId(3)));
  await act(async () => { fireEvent.submit(composer().closest("form")); });
  await waitFor(() => assert.ok(screen.getByText("Couldn't send.")));
  assert.deepEqual(toasts.filter(([k]) => k === "error").at(-1), ["error", "Referenced Thing not found"]);
});

// ── CHAT-027: choosing a search result ──────────────────────────────────────
function stored(id, body, at) {
  return { id, body, created_at: at, author_profile_id: ASHA, kind: "message", attachment: null, pinned_at: null, mentioned_profile_ids: [], thing_reference_ids: [] };
}
function shown(id, body) {
  return { id, body, author: "Asha", authorId: ASHA, avatarUrl: null, at: "2026-11-01T10:00:00Z", kind: "message", attachment: null, pinnedAt: null, mentionedProfileIds: [], thingReferences: [], delivery: "sent" };
}

test("CHAT-027: choosing a search result focuses that message and says it comes from the full history; Back to conversation returns", async () => {
  net.serverRows = [stored(crypto.randomUUID(), "latest note", "2026-12-07T10:00:00Z")];
  const ref = createRef();
  await mount({ ref });
  await waitFor(() => assert.match(feedText(), /latest note/));
  await act(async () => { ref.current.showMessageResult(shown(crypto.randomUUID(), "old budget decision")); });
  assert.match(feedText(), /old budget decision/);
  assert.doesNotMatch(feedText(), /latest note/, "the result is focused on its own");
  const back = screen.getByRole("button", { name: /Showing a search result from the full history · Back to conversation/ });
  await act(async () => { fireEvent.click(back); });
  assert.match(feedText(), /latest note/);
  assert.doesNotMatch(feedText(), /old budget decision/);
});

test("CHAT-027: a result already in the loaded timeline is scrolled into view", async () => {
  const id = crypto.randomUUID();
  net.serverRows = [stored(crypto.randomUUID(), "newer", "2026-12-07T11:00:00Z"), stored(id, "target message", "2026-12-07T10:00:00Z")];
  const scrolled = [];
  const original = window.HTMLElement.prototype.scrollIntoView;
  window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this.textContent); };
  try {
    const ref = createRef();
    await mount({ ref });
    await waitFor(() => assert.match(feedText(), /target message/));
    await act(async () => { ref.current.scrollToMessage(id); });
    assert.equal(scrolled.length, 1);
    assert.match(scrolled[0], /target message/);
    assert.doesNotMatch(scrolled[0], /newer/);
  } finally {
    window.HTMLElement.prototype.scrollIntoView = original;
  }
});
