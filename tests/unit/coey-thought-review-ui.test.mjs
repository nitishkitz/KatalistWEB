import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { createElement as h, act } from "react";
import { render, renderHook, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const commits = [];
let fail = false;
mock.module("@/hooks/useSession", {
  namedExports: { useSession: () => ({ user: { id: "owner" } }) },
});
mock.module("@/features/people/use-assignable", {
  namedExports: { useAssignablePeople: () => [{ profileId: "sudheer", name: "Sudheer" }] },
});
mock.module("@/features/things/description/save-description", {
  namedExports: { saveThingDescription: async () => {} },
});
mock.module("@/features/court/coey/commit", {
  namedExports: {
    CoeyCommitError: class extends Error {},
    commitCoeyItems: async (key, items) => {
      commits.push({ key, items });
      if (fail) throw new Error("Network response lost");
      return { things: [{ thing_id: "created" }] };
    },
  },
});
mock.module("@/lib/session-mode", { namedExports: { isPreviewMode: () => false } });
mock.module("@/lib/authed-fetch", { namedExports: { authedFetch: async () => new Response('{}', {status:503}) } });
const { ThoughtReview } = await import("@/features/court/conversation/ThoughtReview");
const props = {
  scopeKey: "owner:work",
  context: "work",
  initialTitle: "Book a flight",
  initialDescription: "Ask for available options.",
  onBack: () => {},
  onOpenThing: () => {},
};
function mount(extra = {}) {
  const qc = new QueryClient();
  const component = (p) =>
    h(QueryClientProvider, { client: qc }, h(ThoughtReview, { ...props, ...p }));
  const ui = render(component(extra));
  return { qc, ui, rerender: (p) => ui.rerender(component(p)) };
}
test("review does not create anything; suggested revisions preserve manual edits until explicitly replaced", async () => {
  const { ui, qc, rerender } = mount();
  commits.length = 0;
  try {
    fireEvent.change(ui.getByLabelText("Title"), { target: { value: "My manual title" } });
    rerender({ proposal: { title: "Updated title", description: "Revised details" } });
    fireEvent.click(ui.getByRole("button", { name: "Apply suggested changes" }));
    assert.equal(ui.getByLabelText("Title").value, "My manual title");
    assert.equal(ui.getByLabelText("Description").value, "Revised details");
    assert.match(ui.getByText(/Your manual edits were kept/).textContent, /title/);
    assert.equal(commits.length, 0);
    fireEvent.click(ui.getByRole("button", { name: "Replace these fields with the suggestion" }));
    assert.equal(ui.getByLabelText("Title").value, "Updated title");
  } finally {
    cleanup();
    qc.clear();
  }
});
test("an uncertain Toss locks edits and retries the same submission rather than creating a different draft", async () => {
  const { ui, qc } = mount();
  commits.length = 0;
  fail = true;
  try {
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss" })));
    assert.equal(ui.getByLabelText("Title").closest("fieldset").disabled, true);
    assert.equal(commits.length, 1);
    fail = false;
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Check / retry Toss" })));
    assert.equal(commits.length, 2);
    assert.equal(commits[0].key, commits[1].key);
    assert.ok(ui.getByRole("button", { name: "Open Thing →" }));
    assert.equal(ui.queryByRole("button", { name: "Toss" }), null);
  } finally {
    fail = false;
    cleanup();
    qc.clear();
  }
});

test('an untouched prepared draft survives leaving review and reopening',()=>{
 const {ui,qc}=mount();
 try{
  ui.unmount();
  const reopened=render(h(QueryClientProvider,{client:qc},h(ThoughtReview,{...props,initialTitle:'Different proposal',initialDescription:'Different description'})));
  assert.equal(reopened.getByLabelText('Title').value,'Book a flight');
  assert.equal(reopened.getByLabelText('Description').value,'Ask for available options.');
 }finally{cleanup();qc.clear();}
});

test('a pending or uncertain Toss cannot be cleared into a new discussion',async()=>{
 const {useConversationSession}=await import('@/features/court/conversation/use-conversation-session');
 const {setDraft,getDraft}=await import('@/features/drafts/session-drafts');
 const {createThought}=await import('../../src/domain/coey/conversation.ts');
 for(const status of ['submitting','outcome_unknown']){
 const qc=new QueryClient();const d={...createThought({id:'draft',userId:'owner',context:'work',title:'Travel',description:''}),status};
 setDraft(qc,'coey-thought','owner:work',{value:d});
 const ui=renderHook(()=>useConversationSession('owner:work','work'),{wrapper:({children})=>h(QueryClientProvider,{client:qc},children)});
 try{await act(async()=>{await assert.rejects(ui.result.current.clear(),/confirm the previous Toss/);});assert.equal(getDraft(qc,'coey-thought','owner:work').value.id,'draft');assert.equal(ui.result.current.restore('old'),false);}finally{cleanup();qc.clear();}
 }
});

test("a Toss that stays unconfirmed after a retry can be discarded, so the draft never traps the user (review 7 Dec, finding 5)", async () => {
  let backs = 0;
  const { ui, qc } = mount({ onBack: () => { backs += 1; } });
  commits.length = 0;
  fail = true;
  try {
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Toss" })));
    // First failure: only the same-key retry is offered.
    assert.equal(ui.queryByRole("button", { name: /Discard draft anyway/ }), null);
    await act(async () => fireEvent.click(ui.getByRole("button", { name: "Check / retry Toss" })));
    assert.equal(commits.length, 2);
    assert.equal(commits[0].key, commits[1].key);
    assert.match(ui.getByText(/may already exist/).textContent, /check your Court/);
    await act(async () => fireEvent.click(ui.getByRole("button", { name: /Discard draft anyway/ })));
    assert.equal(backs, 1);
    const { getDraft } = await import("@/features/drafts/session-drafts");
    // The stuck draft is gone (the still-mounted review may seed a fresh, editable one).
    assert.notEqual(getDraft(qc, "coey-thought", "owner:work")?.value?.status, "outcome_unknown");
  } finally {
    fail = false;
    cleanup();
    qc.clear();
  }
});
