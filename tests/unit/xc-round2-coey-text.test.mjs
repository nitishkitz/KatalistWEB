import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement as h } from "react";
import { cleanup, render, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Catalogue 07 XC-INJ-008 (web-unit): Coey Ask results on web. A Thing title such as
 * `**bold** <b>x</b>` is user text and must show literally wherever Ask results show a Thing
 * (record rows, the Thing detail block, timeline and comment entries, the heading). Coey's own
 * free-text blocks go through CoeyMarkdown (bold/italic/lists only); HTML in them stays text.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(cleanup);

mock.module("@/features/things/rpc", {
  namedExports: {
    rpcCatchAndStart: async () => {},
    rpcSortThing: async () => {},
    rpcNudgeThing: async () => {},
    rpcUnsnoozeThing: async () => {},
  },
});
const { CoeyResults } = await import("@/features/court/assistant/results/CoeyResults");
const { CoeyMarkdown } = await import("@/features/court/assistant/results/CoeyMarkdown");

const PAYLOAD = "**bold** <b>x</b>";
const SCRIPT = "<img src=x onerror=alert(1)><script>alert(2)</script>";

const rec = (id, over = {}) => ({
  id, title: PAYLOAD, from: "Sudheer", holder: "You", relation: "in_your_court", lifecycle: "waiting_for_catch", lane: "now",
  due_at: null, promise_at: null, snoozed_until: null, follow_up: null, file_count: 0,
  actions: [{ kind: "catch", status: "available" }, { kind: "open", status: "available" }], ...over,
});
const entry = (text) => ({ at: "2026-12-06T10:00:00Z", by: "Asha", text, thing_id: "t1", thing_title: PAYLOAD });

function mount(presentation) {
  const qc = new QueryClient();
  const ui = render(h(QueryClientProvider, { client: qc }, h(CoeyResults, { presentation, onOpenThing: () => {} })));
  return { ui, qc };
}

/** No element was created from the payload: no <b>/<strong> holding "x"/"bold", no img or script. */
function assertNoMarkupFrom(container) {
  for (const el of container.querySelectorAll("b, strong, em")) {
    assert.ok(!["x", "bold"].includes(el.textContent.trim()), `payload became <${el.tagName.toLowerCase()}>${el.textContent}</${el.tagName.toLowerCase()}>`);
  }
  assert.equal(container.querySelector("img, script, iframe"), null, "no HTML element is created from user text");
}

test("XC-INJ-008: a Thing title `**bold** <b>x</b>` shows literally in an Ask result row", () => {
  const { ui, qc } = mount({
    version: 1, scope: { mode: "work", label: "Work court" },
    summary: { heading: "1 Thing in your court" },
    blocks: [{ type: "thing_list", groups: [{ key: "now", title: "Now", total: 1, records: [rec("t1")] }] }],
    completeness: { status: "complete", matched_total: 1, displayed: 1 },
  });
  try {
    const open = ui.getByRole("button", { name: PAYLOAD });
    assert.equal(open.textContent, PAYLOAD, "the row's title is the literal text");
    assertNoMarkupFrom(ui.container);
  } finally { qc.clear(); }
});

test("XC-INJ-008: the same title shows literally in the Thing detail block, its notes and comments", () => {
  const { ui, qc } = mount({
    version: 1, scope: { mode: "work", label: "Work court" },
    summary: { heading: PAYLOAD },
    blocks: [{
      type: "thing_detail", record: rec("t1"), notes: `${PAYLOAD} ${SCRIPT}`, files: [PAYLOAD],
      history: [entry(`Renamed to ${PAYLOAD}`)], comments: [entry(`${PAYLOAD} ${SCRIPT}`)], nudged_at: [],
    }],
    completeness: { status: "complete", matched_total: 1, displayed: 1 },
  });
  try {
    assert.ok(ui.getByRole("heading", { name: PAYLOAD }), "the heading is literal");
    const detail = ui.getByRole("region", { name: `About ${PAYLOAD}` });
    assert.equal(within(detail).getByRole("button", { name: PAYLOAD }).textContent, PAYLOAD);
    assert.ok(detail.textContent.includes(`Notes. ${PAYLOAD} ${SCRIPT}`), "notes stay literal");
    assert.ok(detail.textContent.includes(`Renamed to ${PAYLOAD}`), "history stays literal");
    assertNoMarkupFrom(ui.container);
  } finally { qc.clear(); }
});

test("XC-INJ-008: timeline and comment entries quoting the title show it literally", () => {
  const { ui, qc } = mount({
    version: 1, scope: { mode: "work", label: "Work court" },
    summary: { heading: "Recent activity" },
    blocks: [
      { type: "timeline", title: "Timeline", entries: [entry(`Created ${PAYLOAD}`)] },
      { type: "comments", title: "Comments", entries: [entry(`${PAYLOAD} ${SCRIPT}`)] },
    ],
    completeness: { status: "complete", matched_total: 2, displayed: 2 },
  });
  try {
    assert.ok(ui.container.textContent.includes(`Created ${PAYLOAD}`));
    assert.ok(ui.container.textContent.includes(SCRIPT));
    assertNoMarkupFrom(ui.container);
  } finally { qc.clear(); }
});

test("XC-INJ-008: HTML in Coey's own free-text answer block stays text (CoeyMarkdown never parses HTML)", () => {
  const ui = render(h(CoeyMarkdown, { text: `Here is <b>x</b> and ${SCRIPT}\n- item <i>y</i>\n| a | <b>z</b> |\n|---|---|\n| 1 | 2 |` }));
  assert.ok(ui.container.textContent.includes("Here is <b>x</b> and"));
  assert.ok(ui.container.textContent.includes("<i>y</i>"));
  assert.equal(ui.container.querySelector("img, script, i"), null);
  for (const el of ui.container.querySelectorAll("b, strong")) assert.notEqual(el.textContent, "x");
});
