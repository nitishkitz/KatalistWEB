import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, after } from "node:test";
import { createElement as h } from "react";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.Node = window.Node;
window.Range.prototype.getClientRects = () => [];
window.Range.prototype.getBoundingClientRect = () => ({
  top: 0,
  left: 0,
  bottom: 0,
  right: 0,
  width: 0,
  height: 0,
});
window.HTMLElement.prototype.getClientRects = () => [];
let fail = false,
  calls = [];
mock.module("@/features/things/description/save-description", {
  namedExports: {
    saveThingDescription: async (id, document, revision) => {
      calls.push({ id, document, revision });
      if (fail) throw new Error("Network unavailable");
      return { descriptionDocument: document, descriptionRevision: revision + 1 };
    },
  },
});
mock.module("@/lib/authed-fetch", {
  namedExports: {
    authedFetch: async () =>
      new Response(
        JSON.stringify({
          preview: {
            title: "Real booking title",
            host: "example.com",
            description: "Booking metadata",
            image: "https://example.com/thumb.jpg",
          },
        }),
        { status: 200 },
      ),
  },
});
const { ThingDescription } = await import("@/features/things/description/ThingDescription");
const { DescriptionReadView } = await import("@/features/things/description/DescriptionReadView");
const thing = {
  id: "t-description",
  title: "Tickets",
  owner: { id: "owner" },
  descriptionRevision: 0,
};
// Query clients keep a 5-minute garbage-collection timer per cached query, which holds the test process open after the last test.
const createdClients = new Set();
after(() => { for (const client of createdClients) client.clear(); });
function mount(
  t = thing,
  canEdit = true,
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  createdClients.add(qc);
  const wrapper = ({ children }) =>
    h(QueryClientProvider, { client: qc }, h(InteractionBlockerProvider, null, children));
  // The parent supplies the Thing from the query cache, exactly as in the app, so a save re-renders ThingDescription with the
  // saved revision. A parent that keeps passing the stale revision after its own save is not a state the app can reach, and in
  // this harness it made the editor spin until the process ran out of memory.
  const Parent = () => {
    const { data } = useQuery({ queryKey: ["thing", t.id], queryFn: () => t, initialData: t, staleTime: Infinity });
    return h(ThingDescription, { thing: data, canEdit });
  };
  return { ...render(h(Parent), { wrapper }), qc, wrapper };
}
test("empty descriptions hide the whole section for non-editors", () => {
  const ui = mount(thing, false);
  assert.equal(ui.container.querySelector(".thing-description"), null);
  assert.ok(ui.queryByText("No description yet.") === null, "expected the element to be gone");
  cleanup();
  ui.qc.clear();
});

function paste(ui, text) {
  const clipboardData = {
    getData: (format) => (format === "text/plain" ? text : ""),
    files: [],
    types: ["text/plain"],
  };
  fireEvent.paste(ui.getByRole("textbox", { name: "Description" }), { clipboardData });
}
test("owner editing supports save, cancel, draft recovery and inline network failure", async () => {
  calls = [];
  fail = false;
  let ui = mount();
  fireEvent.click(ui.getByRole("button", { name: "+ Add description" }));
  await waitFor(() => assert.ok(ui.getByRole("textbox", { name: "Description" })));
  assert.ok(ui.getByRole("button", { name: "Save" }).disabled);
  paste(ui, "Travel notes");
  await waitFor(() => assert.equal(ui.getByRole("button", { name: "Save" }).disabled, false));
  const qc = ui.qc;
  ui.unmount();
  ui = mount(thing, true, qc);
  await waitFor(() =>
    assert.match(ui.getByRole("textbox", { name: "Description" }).textContent, /Travel notes/),
  );
  fail = true;
  fireEvent.click(ui.getByRole("button", { name: "Save" }));
  await waitFor(() => assert.match(ui.getByRole("alert").textContent, /Network unavailable/));
  assert.match(ui.getByRole("textbox", { name: "Description" }).textContent, /Travel notes/);
  fail = false;
  fireEvent.click(ui.getByRole("button", { name: "Save" }));
  await waitFor(() => assert.ok(ui.queryByRole("textbox", { name: "Description" }) === null, "expected the element to be gone"));
  assert.equal(qc.getQueryData(["thing", thing.id]).descriptionRevision, 1);
  assert.equal(calls.at(-1).revision, 0);
  cleanup();
  ui = mount({ ...thing, description: "Saved notes" });
  fireEvent.click(ui.getByRole("button", { name: "Edit", exact: true }));
  await waitFor(() => assert.ok(ui.getByRole("textbox", { name: "Description" })));
  paste(ui, " changed");
  fireEvent.click(ui.getByRole("button", { name: "Cancel", exact: true }));
  assert.match(ui.container.textContent, /Saved notes/);
  assert.doesNotMatch(ui.container.textContent, /changed/);
  cleanup();
});
test("non-owner is read-only and ownership or revision change disables an open editor", async () => {
  let ui = mount({ ...thing, description: "Saved notes" }, false);
  assert.ok(ui.queryByRole("button", { name: "Edit", exact: true }) === null, "expected the element to be gone");
  assert.ok(ui.queryByRole("textbox") === null, "expected the element to be gone");
  cleanup();
  ui = mount();
  fireEvent.click(ui.getByRole("button", { name: "+ Add description" }));
  await waitFor(() => assert.ok(ui.getByRole("textbox", { name: "Description" })));
  paste(ui, "New notes");
  ui.rerender(h(ThingDescription, { thing: { ...thing, descriptionRevision: 1 }, canEdit: true }));
  assert.ok(ui.getByRole("button", { name: "Save" }).disabled);
  assert.match(ui.getByRole("alert").textContent, /another session/);
  ui.rerender(
    h(ThingDescription, { thing: { ...thing, owner: { id: "another-owner" } }, canEdit: false }),
  );
  assert.ok(ui.getByRole("button", { name: "Save" }).disabled);
  assert.match(ui.getByRole("alert").textContent, /Ownership changed/);
  cleanup();
});
test("saved formatting and safe URL previews render; metadata failure does not prevent editing", async () => {
  const document = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Booking",
            marks: [
              { type: "bold" },
              { type: "italic" },
              { type: "link", attrs: { href: "https://example.com/" } },
            ],
          },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Train" }] }],
          },
        ],
      },
    ],
  };
  let ui = render(h(DescriptionReadView, { document }));
  // The link must sit inside both the bold and the italic mark; the order in which the two wrap it is not part of the contract.
  const formatted = ui.container.querySelector("a");
  assert.ok(formatted?.closest("strong") && formatted.closest("em"), "the link keeps both bold and italic");
  assert.equal(formatted.getAttribute("rel"), "noopener noreferrer nofollow");
  assert.equal(ui.container.querySelector("ul li").textContent, "Train");
  cleanup();
  ui = mount({ ...thing, descriptionDocument: document }, false);
  await waitFor(() => assert.ok(ui.getByText("Real booking title")));
  const card = ui.getByText("Real booking title").closest("a");
  assert.equal(card.href, "https://example.com/");
  assert.equal(card.target, "_blank");
  cleanup();
});
