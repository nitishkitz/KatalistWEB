import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Review 7 Dec, finding 6: when the first commit response was lost, the retry gets
 * `replayed: true` and used to skip the references silently. add_thing_references is
 * ON CONFLICT DO NOTHING, so the replay must complete them.
 */
let reply;
const referenceCalls = [];
mock.module("@/integrations/supabase/client", {
  namedExports: { supabase: { rpc: async () => reply } },
});
mock.module("@/features/thing-references/rpc", {
  namedExports: { rpcAddThingReferences: async (thingId, refs) => { referenceCalls.push([thingId, refs.map((r) => r.id)]); } },
});
const { commitCoeyItems } = await import("@/features/court/coey/commit");
const refs = [{ id: "ref-1", title: "Earlier Thing" }];

for (const replayed of [false, true]) {
  test(`references are saved when the commit is ${replayed ? "a replay" : "new"}`, async () => {
    referenceCalls.length = 0;
    reply = { data: { things: [{ index: 0, thing_id: "t1", group_id: null }], replayed }, error: null };
    const result = await commitCoeyItems("key-1", [{ title: "Book venue" }], refs);
    assert.equal(result.replayed, replayed);
    assert.deepEqual(referenceCalls, [["t1", ["ref-1"]]]);
  });
}

test("a commit error is reported, not swallowed", async () => {
  reply = { data: null, error: { message: "denied", code: "42501" } };
  await assert.rejects(commitCoeyItems("key-2", [{ title: "x" }]), (e) => e.forbidden === true && e.rejected === true);
});
