// Catalogue 04 · NUDGE-021, NUDGE-031, NUDGE-033, NUDGE-043 rate limit (B-08
// family) for POST /api/assistant/nudge, plus the "How nudges work" copy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, mock, beforeEach } from "node:test";
import { fakeSupabase, inValue } from "../support/fake-supabase-client.mjs";

const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
let rows = [];
let client;
mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (config) => config } });
mock.module("@/lib/assistant-route.server", {
  namedExports: {
    requireAssistantUser: async () => ({ userId: "user-nudge", client }),
    assistantJson: (body, status = 200) => Response.json(body, { status }),
  },
});
const { Route } = await import("../../src/routes/api/assistant/nudge.ts");
const send = (body) =>
  Route.server.handlers.POST({ request: new Request("http://local/api/assistant/nudge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

beforeEach(() => {
  rows = ids.map((id) => ({ id, title: id, current_assignee_actor_id: actorId, work_status: "not_started", acknowledgement: "caught" }));
  client = fakeSupabase({ tables: { things: (q) => ({ data: rows.filter((r) => (inValue(q, "id") ?? []).includes(r.id)) }) }, rpc: { nudge_thing: () => ({ data: { id: "n" }, error: null }) } });
});

test("NUDGE-031: when every selected Thing is sorted, cancelled or completed, the route answers 409 'There are no eligible Things left to nudge.'", async () => {
  rows = rows.map((r, i) => ({ ...r, work_status: ["sorted", "cancelled"][i] }));
  const response = await send({ actorId, thingIds: ids });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).message, "There are no eligible Things left to nudge.");
  assert.equal(client.rpcCalls.length, 0);
});

test("NUDGE-033: the message is trimmed to 500 characters and a blank message is sent as null, with reason quiet", async () => {
  await send({ actorId, thingIds: [ids[0]], message: `  ${"m".repeat(700)}  ` });
  assert.equal(client.rpcCalls[0].args.p_message.length, 500);
  assert.equal(client.rpcCalls[0].args.p_reason, "quiet");
  await send({ actorId, thingIds: [ids[1]], message: "   " });
  assert.equal(client.rpcCalls[1].args.p_message ?? null, null);
});

test("NUDGE-043: /api/assistant/nudge is rate limited per user like the other assistant routes", async () => {
  let limited = null;
  for (let i = 0; i < 40 && !limited; i += 1) {
    const response = await send({ actorId, thingIds: [ids[0]] });
    if (response.status === 429) limited = response;
  }
  assert.ok(limited, "40 batch nudges in a row were never rate limited");
});

test("NUDGE-021: 'How nudges work' does not promise the retired automatic-nudge rules (D19)", () => {
  const source = readFileSync(new URL("../../src/routes/nudges.tsx", import.meta.url), "utf8");
  const dialog = source.slice(source.indexOf("How nudges work</DialogTitle>"), source.indexOf("</DialogContent>", source.indexOf("How nudges work</DialogTitle>")));
  assert.ok(dialog.length > 0);
  assert.match(dialog, /You can nudge a Thing once a day\./, "the once-a-day manual rule (D25) is described");
  assert.doesNotMatch(dialog, /automatic nudge per Thing every 24 hours/, "describes the retired 24 h auto-nudge");
  assert.doesNotMatch(dialog, /Reactivation nudges/, "describes reactivation, which is never computed");
  assert.doesNotMatch(dialog, /automatic nudges pause\s+during this window/, "says quiet hours pause automatic nudges, which follow-ups ignore");
});
