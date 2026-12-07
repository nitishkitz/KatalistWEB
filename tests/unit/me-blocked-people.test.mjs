import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, beforeEach, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Me → Privacy → Blocked people: list_my_blocks() shows who I blocked
 * (from Team → Contacts → Block) and unblock_contact() removes a block.
 * A database without the functions hides the section.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let blocks = [];
let listError = null;
let unblockError = null;
const rpcCalls = [];
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: {
    rpc: async (name, params) => {
      rpcCalls.push([name, params]);
      if (name === "list_my_blocks") return { data: listError ? null : blocks, error: listError };
      if (name === "unblock_contact") {
        if (unblockError) return { data: null, error: unblockError };
        blocks = blocks.filter((b) => b.profile_id !== params.p_other_profile_id);
        return { data: true, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    },
  } },
});
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ session: { access_token: "t" }, user: { id: "u1", app_metadata: {} } }), DEMO_PERSONAS: [], getStoredDemoSession: () => null },
});
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false, demoEnabled: false } });
const toasts = [];
mock.module("sonner", { namedExports: { toast: { success: (m) => toasts.push(["ok", m]), error: (m) => toasts.push(["error", m]) } } });

const { BlockedPeopleSettings } = await import("@/features/me/BlockedPeopleSettings");
const { mapBlocks } = await import("@/features/me/use-blocked-people");

let qc;
async function mount() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(BlockedPeopleSettings))); });
}

beforeEach(() => {
  blocks = [
    { profile_id: "p2", display_name: "Ravi Kumar", blocked_at: "2026-12-05T09:00:00Z" },
    { profile_id: "p3", display_name: "Meera Shah", blocked_at: "2026-12-01T09:00:00Z" },
  ];
  listError = null; unblockError = null; rpcCalls.length = 0; toasts.length = 0;
});
afterEach(() => cleanup());

test("rows map to people, with a fallback name and no broken rows", () => {
  assert.deepEqual(mapBlocks([
    { profile_id: "p2", display_name: " Ravi ", blocked_at: "2026-12-05T09:00:00Z" },
    { profile_id: "p4", display_name: null, blocked_at: null },
    { display_name: "no id" },
  ]), [
    { profileId: "p2", name: "Ravi", blockedAt: "2026-12-05T09:00:00Z" },
    { profileId: "p4", name: "Member", blockedAt: null },
  ]);
  assert.deepEqual(mapBlocks(null), []);
});

test("blocked people are listed with the date they were blocked", async () => {
  await mount();
  await waitFor(() => assert.ok(screen.getByText("Ravi Kumar")));
  assert.ok(screen.getByText("Meera Shah"));
  assert.ok(screen.getByText("Blocked 5 Dec 2026"));
  assert.deepEqual(rpcCalls[0], ["list_my_blocks", undefined]);
});

test("Unblock calls unblock_contact and removes the person", async () => {
  await mount();
  await waitFor(() => assert.ok(screen.getByRole("button", { name: "Unblock Ravi Kumar" })));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Unblock Ravi Kumar" })); });
  await waitFor(() => assert.ok(!screen.queryByText("Ravi Kumar")));
  assert.deepEqual(rpcCalls.find(([n]) => n === "unblock_contact"), ["unblock_contact", { p_other_profile_id: "p2" }]);
  assert.deepEqual(toasts.at(-1), ["ok", "Ravi is unblocked. They can send you requests again."]);
  assert.ok(screen.getByText("Meera Shah"));
});

test("a failed unblock keeps the person and says why", async () => {
  unblockError = { code: "P0001", message: "not authenticated" };
  await mount();
  await waitFor(() => assert.ok(screen.getByRole("button", { name: "Unblock Ravi Kumar" })));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Unblock Ravi Kumar" })); });
  await waitFor(() => assert.equal(toasts.at(-1)?.[0], "error"));
  assert.ok(screen.getByText("Ravi Kumar"));
});

test("no blocks shows a plain empty line", async () => {
  blocks = [];
  await mount();
  await waitFor(() => assert.ok(screen.getByText("You haven’t blocked anyone.")));
});

test("without the blocking functions the section is hidden", async () => {
  listError = { code: "PGRST202", message: "Could not find the function public.list_my_blocks" };
  await mount();
  await waitFor(() => assert.equal(rpcCalls.length, 1));
  await waitFor(() => assert.ok(!screen.queryByText("Blocked people")));
});

test("another read error offers Try again", async () => {
  listError = { code: "500", message: "boom" };
  await mount();
  await waitFor(() => assert.ok(screen.getByText("Couldn’t load blocked people.")));
  listError = null;
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
  await waitFor(() => assert.ok(screen.getByText("Ravi Kumar")));
});
