import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h, act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";

/**
 * Catalogue 01, /connect/$handle (src/routes/connect.$handle.tsx) rendered for real with the hub RPCs,
 * router and session replaced by recorders. CONN-001..007.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const state = {};
function reset() {
  Object.assign(state, {
    handle: "ab2c3d4e5f",
    session: { access_token: "t", user: { id: "me" } },
    loading: false,
    find: async () => null,
    findCalls: [],
    sendCalls: [],
    respondCalls: [],
    actionError: null,
    navigations: [],
    toasts: [],
  });
}
reset();
const stableNavigate = (o) => state.navigations.push(o);
mock.module("@tanstack/react-router", {
  namedExports: {
    createFileRoute: () => (opts) => ({ ...opts, useParams: () => ({ handle: state.handle }) }),
    useNavigate: () => stableNavigate,
    Link: ({ to, children, className }) => h("a", { href: to, className }, children),
  },
});
const sessions = new WeakMap();
mock.module("@/hooks/useSession", {
  namedExports: {
    useSession: () => {
      const key = state.session ?? state;
      if (!sessions.has(key)) sessions.set(key, { session: state.session, loading: state.loading, user: state.session?.user ?? null });
      return sessions.get(key);
    },
  },
});
mock.module("@/components/katalist/Logo", { namedExports: { Logo: () => null } });
mock.module("@/components/katalist/PersonAvatar", { namedExports: { PersonAvatar: ({ name }) => h("span", { "data-avatar": name }) } });
const toast = (m) => state.toasts.push(["info", m]);
toast.success = (m) => state.toasts.push(["ok", m]);
toast.error = (m) => state.toasts.push(["error", m]);
mock.module("sonner", { namedExports: { toast } });
mock.module("@/features/hub/rpc", {
  namedExports: {
    rpcFindPersonForConnect: async (handle) => (state.findCalls.push(handle), state.find(handle)),
    rpcSendContactRequest: async (id) => {
      state.sendCalls.push(id);
      if (state.actionError) throw state.actionError;
    },
    rpcRespondContactRequest: async (id, accept) => {
      state.respondCalls.push([id, accept]);
      if (state.actionError) throw state.actionError;
    },
  },
});
const { Route } = await import("@/routes/connect.$handle");
const Page = Route.component;
const person = (over = {}) => ({ profile_id: "p-asha", display_name: "Asha Rao", avatar_url: null, state: "none", request_id: null, ...over });

async function mount() {
  await act(async () => {
    render(h(Page));
  });
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}
beforeEach(reset);
afterEach(() => cleanup());

test("CONN-001: signed out, /connect/<handle> replaces to /auth?redirect=/connect/<handle> and looks nothing up", async () => {
  state.session = null;
  await mount();
  assert.deepEqual(state.navigations, [{ to: "/auth", search: { redirect: "/connect/ab2c3d4e5f" }, replace: true }]);
  assert.equal(state.findCalls.length, 0);
});

test("CONN-002: signed in, the page reads 'Looking up this link…' and then shows the person's name from find_person_for_connect", async () => {
  let release;
  state.find = () => new Promise((r) => (release = () => r(person())));
  await mount();
  assert.ok(screen.getByText("Looking up this link…"));
  assert.deepEqual(state.findCalls, ["ab2c3d4e5f"]);
  await act(async () => release());
  await waitFor(() => assert.ok(screen.getByText("Asha Rao")));
  assert.ok(!screen.queryByText("Looking up this link…"));
});

test("CONN-003: 'Send a connection request' calls send_contact_request(profile_id), shows 'Request sent…' and toasts", async () => {
  state.find = async () => person();
  await mount();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Send a connection request/ })));
  assert.deepEqual(state.sendCalls, ["p-asha"]);
  assert.ok(screen.getByText("Request sent. They’ll see it in Team."));
  assert.deepEqual(state.toasts.at(-1), ["ok", "Request sent to Asha"]);
  assert.ok(!screen.queryByRole("button"));
});

test("CONN-004: 'Accept their request' calls respond_contact_request(request_id, true) and shows 'You’re connected.'", async () => {
  state.find = async () => person({ state: "pending_in", request_id: "req-9" });
  await mount();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Accept their request/ })));
  assert.deepEqual(state.respondCalls, [["req-9", true]]);
  assert.equal(state.sendCalls.length, 0);
  assert.ok(screen.getByText("You’re connected."));
  assert.deepEqual(state.toasts.at(-1), ["ok", "You and Asha are connected"]);
});

test("CONN-005: self, connected and pending_out show their line and no action button", async () => {
  for (const [s, line] of [["self", "This is your own link."], ["connected", "You’re connected."], ["pending_out", "Request sent. They’ll see it in Team."]]) {
    state.find = async () => person({ state: s });
    await mount();
    assert.ok(screen.getByText(line), s);
    assert.ok(!screen.queryByRole("button"), s);
    cleanup();
  }
});

test("CONN-006: an unknown, rotated or blocked handle (no result) reads 'This link isn’t active. Ask the person for a new one.'", async () => {
  state.find = async () => null;
  await mount();
  assert.ok(screen.getByText("This link isn’t active. Ask the person for a new one."));
  assert.ok(!screen.queryByRole("button"));
});

test("CONN-007: a lookup error shows the alert; a failed action toasts the domain message and re-enables the button", async () => {
  state.find = async () => {
    throw new TypeError("Failed to fetch");
  };
  await mount();
  assert.equal(screen.getByRole("alert").textContent, "Couldn’t open this link. Check your connection and try again.");
  cleanup();
  state.find = async () => person();
  state.actionError = { message: "You have blocked this person." };
  await mount();
  const button = screen.getByRole("button", { name: /Send a connection request/ });
  await act(async () => fireEvent.click(button));
  assert.equal(state.toasts.at(-1)[0], "error");
  assert.ok(state.toasts.at(-1)[1].length > 0);
  assert.equal(screen.getByRole("button", { name: /Send a connection request/ }).disabled, false);
});
