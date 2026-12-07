import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { createElement as h } from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 07 XC-SESS-003 (web part, Thing description): the session expired, then the
 * description is saved. The typed description is kept and the message says to sign in again,
 * not "JWT expired". The real ThingDescription and the real saveThingDescription run; only the
 * RPC transport (callUngeneratedRpc) answers as PostgREST does for an expired token.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.Node = window.Node;
window.Range.prototype.getClientRects = () => [];
window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
window.HTMLElement.prototype.getClientRects = () => [];

let rpcResult = { data: null, error: { message: "JWT expired", code: "PGRST301", details: null, hint: null } };
const rpcCalls = [];
mock.module("@/integrations/supabase/rpcs", {
  namedExports: { callUngeneratedRpc: async (name, args) => { rpcCalls.push([name, args]); return rpcResult; } },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false, isPreviewSession: () => false, demoEnabled: () => false } });
mock.module("@/lib/authed-fetch", { namedExports: { authedFetch: async () => new Response(JSON.stringify({ preview: null }), { status: 200 }) } });

const { ThingDescription } = await import("@/features/things/description/ThingDescription");

const thing = { id: "t-sess", title: "Tickets", owner: { id: "owner" }, descriptionRevision: 0 };
const clients = new Set();
after(() => { for (const c of clients) c.clear(); });

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.add(qc);
  const Parent = () => {
    const { data } = useQuery({ queryKey: ["thing", thing.id], queryFn: () => thing, initialData: thing, staleTime: Infinity });
    return h(ThingDescription, { thing: data, canEdit: true });
  };
  return render(h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, h(Parent))));
}
function paste(ui, text) {
  fireEvent.paste(ui.getByRole("textbox", { name: "Description" }), {
    clipboardData: { getData: (f) => (f === "text/plain" ? text : ""), files: [], types: ["text/plain"] },
  });
}

test("XC-SESS-003: an expired session on description save keeps the text and asks the person to sign in again", async () => {
  const ui = mount();
  try {
    fireEvent.click(ui.getByRole("button", { name: "+ Add description" }));
    await waitFor(() => assert.ok(ui.getByRole("textbox", { name: "Description" })));
    paste(ui, "Gate opens at 9, bring ID");
    await waitFor(() => assert.equal(ui.getByRole("button", { name: "Save" }).disabled, false));
    fireEvent.click(ui.getByRole("button", { name: "Save" }));
    const alert = await waitFor(() => ui.getByRole("alert"));
    assert.equal(rpcCalls.at(-1)[0], "set_thing_description");
    assert.match(ui.getByRole("textbox", { name: "Description" }).textContent, /Gate opens at 9, bring ID/, "the typed text is kept");
    assert.match(alert.textContent, /sign in/i, `expected a sign-in message, got "${alert.textContent}"`);
    assert.doesNotMatch(alert.textContent, /jwt/i, "the raw token error is never shown");
  } finally { cleanup(); }
});
