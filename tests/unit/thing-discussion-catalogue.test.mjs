import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, afterEach } from "node:test";
import { createElement as h, useState } from "react";
import { act } from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";

/**
 * Catalogue 02 (Court and Things): the Thing discussion composer and its
 * empty and error states (CMT-002, CMT-006, CMT-007, CMT-013, ACTV-002,
 * FILE-010), plus mention merging (MENT-007) and mention keyboard use
 * (MENT-009). Real components; only the avatar directory is stubbed.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

mock.module("@/features/people/directory", {
  namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null },
});

const { ThingDiscussion } = await import("@/features/things/components/ThingDiscussion");
const { ActivityTimeline } = await import("@/features/things/components/ActivityTimeline");
const { ThingAttachments } = await import("@/features/things/components/ThingAttachments");
const { MentionInput } = await import("@/features/mentions/MentionInput");
const { mergeMentionPeople, filterMentionPeople } = await import("@/features/mentions/mention-trigger");

afterEach(() => cleanup());

const noop = () => {};

function discussionProps(overrides = {}) {
  return {
    variant: "default",
    tab: "comments",
    onTabChange: noop,
    comments: [],
    commentsHasMore: false,
    commentsOlderError: false,
    commentsLoadingOlder: false,
    onLoadOlderComments: noop,
    commentsError: false,
    unreadCommentCount: 0,
    events: [],
    activityHasMore: false,
    activityOlderError: false,
    activityLoadingOlder: false,
    onLoadOlderActivity: noop,
    activityError: false,
    commentAttachments: [],
    onRemoveCommentAttachment: noop,
    comment: "",
    onCommentChange: noop,
    onSubmitComment: noop,
    mentionPeople: [],
    mentions: [],
    postIsPending: false,
    onOpenCommentFileDialog: noop,
    commentFileInput: null,
    canComment: true,
    ...overrides,
  };
}

const submitButton = (container) => container.querySelector('form button[type="submit"]');

/* CMT-002 */

for (const variant of ["default", "court"]) {
  test(`CMT-002: an empty comment with no file or reference cannot be sent (${variant} composer)`, async () => {
    let submits = 0;
    const { container } = render(h(ThingDiscussion, discussionProps({ variant, comment: "   ", onSubmitComment: () => (submits += 1) })));
    const button = submitButton(container);
    assert.ok(button, "the composer has a submit button");
    assert.equal(button.disabled, true, "Send is disabled for whitespace-only text with no file or reference");
    await act(async () => {
      fireEvent.click(button);
    });
    assert.equal(submits, 0, "a disabled Send never submits");
  });

  test(`CMT-002: a comment with text, a file or a reference can be sent (${variant} composer)`, () => {
    const withText = render(h(ThingDiscussion, discussionProps({ variant, comment: "Hello" })));
    assert.equal(submitButton(withText.container).disabled, false);
    cleanup();
    const withFile = render(h(ThingDiscussion, discussionProps({ variant, commentAttachments: [{ id: "f1", name: "a.pdf", type: "pdf" }] })));
    assert.equal(submitButton(withFile.container).disabled, false);
  });
}

/* CMT-006 */

for (const variant of ["default", "court"]) {
  test(`CMT-006: an empty thread says "No comments yet." (${variant})`, () => {
    const { getByText } = render(h(ThingDiscussion, discussionProps({ variant })));
    assert.ok(getByText("No comments yet."));
  });
}

/* CMT-007 */

for (const variant of ["default", "court"]) {
  test(`CMT-007: a comments read failure shows "Couldn't load comments." with Retry (${variant})`, async () => {
    let retries = 0;
    const { container } = render(
      h(ThingDiscussion, discussionProps({ variant, commentsError: true, onRetryComments: () => (retries += 1) })),
    );
    const alert = container.querySelector('[role="alert"]');
    assert.ok(alert, "the read failure is announced as an alert");
    assert.match(alert.textContent, /Couldn't load comments\./);
    const retry = [...alert.querySelectorAll("button")].find((b) => b.textContent.trim() === "Retry");
    assert.ok(retry, "the alert offers Retry");
    await act(async () => {
      fireEvent.click(retry);
    });
    assert.equal(retries, 1);
  });
}

for (const variant of ["default", "court"]) {
  test(`CMT-007: a comments read failure does not also claim "No comments yet." (${variant})`, () => {
    const { container } = render(h(ThingDiscussion, discussionProps({ variant, commentsError: true, onRetryComments: noop })));
    assert.ok(container.querySelector('[role="alert"]'));
    assert.equal(container.textContent.includes("No comments yet."), false, "a failed read must not also say the thread is empty");
  });
}

/* CMT-013 */

test("CMT-013: court composer controls are labelled (Attach file, Mention someone, a named send button)", () => {
  const people = [{ id: "a1", name: "Priya Rao", initials: "PR" }];
  const { getByRole, container } = render(h(ThingDiscussion, discussionProps({ variant: "court", comment: "x", mentionPeople: people })));
  assert.ok(getByRole("button", { name: "Attach file" }));
  assert.ok(getByRole("button", { name: "Mention someone" }));
  assert.ok(getByRole("combobox", { name: "Reply to this Thing" }));
  assert.ok(submitButton(container).textContent.trim().length > 0, "the send button has an accessible name");
});

test("CMT-013: default composer controls are labelled (Attach file, the comment box, a named send button)", () => {
  const { getByRole, container } = render(h(ThingDiscussion, discussionProps({ comment: "x" })));
  assert.ok(getByRole("button", { name: "Attach file" }));
  assert.ok(getByRole("combobox", { name: "Write a comment" }));
  assert.ok(submitButton(container).textContent.trim().length > 0, "the send button has an accessible name");
});

/* ACTV-002 */

test("ACTV-002: empty activity says \"Movement will appear here.\"", () => {
  const { getByText, queryByRole } = render(
    h(ActivityTimeline, { events: [], hasMore: false, olderError: false, loadingOlder: false, onLoadOlder: noop, error: false }),
  );
  assert.ok(getByText("Movement will appear here."));
  assert.equal(queryByRole("alert"), null);
});

test("ACTV-002: a failed activity read says \"Couldn't load activity. Retry by reopening this Thing.\"", () => {
  const { getByRole, queryByText } = render(
    h(ActivityTimeline, { events: [], hasMore: false, olderError: false, loadingOlder: false, onLoadOlder: noop, error: true }),
  );
  assert.equal(getByRole("alert").textContent, "Couldn't load activity. Retry by reopening this Thing.");
  assert.equal(queryByText("Movement will appear here."), null);
});

/* FILE-010 */

test("FILE-010: with no files, \"No files attached yet\" shows", () => {
  const { getByText } = render(
    h(ThingAttachments, {
      files: [],
      activeFileId: null,
      viewOnly: false,
      isLoading: false,
      attachmentsUnavailable: false,
      onRetry: noop,
      onSelectFile: noop,
      onAddFileClick: noop,
      fileInput: null,
    }),
  );
  assert.ok(getByText("No files attached yet"));
});

/* MENT-007 */

test("MENT-007: two different people with the same name both stay mentionable", () => {
  const merged = mergeMentionPeople(
    [{ id: "actor-priya-1", name: "Priya Sharma", initials: "PS" }],
    [{ id: "actor-priya-2", name: "Priya Sharma", initials: "PS" }],
  );
  assert.deepEqual(
    merged.map((p) => p.id).sort(),
    ["actor-priya-1", "actor-priya-2"],
    "distinct ids must not collapse into one entry because the names match",
  );
});

test("MENT-007: the same person listed twice (same id) is still merged once", () => {
  const merged = mergeMentionPeople(
    [{ id: "actor-priya-1", name: "Priya Sharma", initials: "PS" }],
    [{ id: "actor-priya-1", name: "Priya Sharma", initials: "PS", avatarUrl: "https://cdn.example/p.png" }],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].avatarUrl, "https://cdn.example/p.png");
});

/* MENT-009 */

const PEOPLE = [
  { id: "a-priya", name: "Priya Rao", initials: "PR" },
  { id: "a-pradeep", name: "Pradeep Kumar", initials: "PK" },
  { id: "a-ravi", name: "Ravi Iyer", initials: "RI" },
];

function MentionHarness({ onState }) {
  const [value, setValue] = useState("");
  const [mentions, setMentions] = useState([]);
  return h(MentionInput, {
    value,
    mentions,
    people: PEOPLE,
    ariaLabel: "Write a comment",
    onChange: (next, nextMentions) => {
      setValue(next);
      setMentions(nextMentions);
      onState?.(next, nextMentions);
    },
  });
}

async function typeAt(input, text) {
  await act(async () => {
    input.focus();
    fireEvent.change(input, { target: { value: text, selectionStart: text.length } });
  });
}

test("MENT-009: typing @ opens an announced listbox wired to the combobox", async () => {
  const { getByRole } = render(h(MentionHarness));
  const input = getByRole("combobox", { name: "Write a comment" });
  assert.equal(input.getAttribute("aria-expanded"), "false");
  await typeAt(input, "@");
  const listbox = getByRole("listbox", { name: "Mention someone" });
  assert.equal(input.getAttribute("aria-expanded"), "true");
  assert.equal(input.getAttribute("aria-controls"), listbox.id);
  const options = listbox.querySelectorAll('[role="option"]');
  assert.equal(options.length, 3);
  assert.equal(input.getAttribute("aria-activedescendant"), options[0].id);
  assert.equal(options[0].getAttribute("aria-selected"), "true");
});

test("MENT-009: ArrowDown and ArrowUp move the active option and wrap", async () => {
  const { getByRole } = render(h(MentionHarness));
  const input = getByRole("combobox", { name: "Write a comment" });
  await typeAt(input, "@");
  const optionIds = () => [...getByRole("listbox").querySelectorAll('[role="option"]')].map((o) => o.id);
  await act(async () => fireEvent.keyDown(input, { key: "ArrowDown" }));
  assert.equal(input.getAttribute("aria-activedescendant"), optionIds()[1]);
  await act(async () => fireEvent.keyDown(input, { key: "ArrowUp" }));
  await act(async () => fireEvent.keyDown(input, { key: "ArrowUp" }));
  assert.equal(input.getAttribute("aria-activedescendant"), optionIds()[2], "ArrowUp from the first option wraps to the last");
});

for (const key of ["Enter", "Tab"]) {
  test(`MENT-009: ${key} chooses the active person and closes the menu`, async () => {
    let last = null;
    const { getByRole, queryByRole } = render(h(MentionHarness, { onState: (value, mentions) => (last = { value, mentions }) }));
    const input = getByRole("combobox", { name: "Write a comment" });
    await typeAt(input, "@pr");
    await act(async () => fireEvent.keyDown(input, { key: "ArrowDown" }));
    await act(async () => fireEvent.keyDown(input, { key }));
    assert.equal(last.value, "@Pradeep Kumar ");
    assert.deepEqual(last.mentions, [{ id: "a-pradeep", label: "@Pradeep Kumar", start: 0, end: 14 }]);
    assert.equal(queryByRole("listbox"), null);
    assert.equal(input.getAttribute("aria-expanded"), "false");
  });
}

test("MENT-009: Escape closes the menu without inserting anyone", async () => {
  let last = null;
  const { getByRole, queryByRole } = render(h(MentionHarness, { onState: (value, mentions) => (last = { value, mentions }) }));
  const input = getByRole("combobox", { name: "Write a comment" });
  await typeAt(input, "hi @ra");
  assert.ok(getByRole("listbox"));
  await act(async () => fireEvent.keyDown(input, { key: "Escape" }));
  assert.equal(queryByRole("listbox"), null);
  assert.equal(last.value, "hi @ra");
  assert.deepEqual(last.mentions, []);
});

/* MENT-001 (web input) */

test("MENT-001: in the comment box, @ at the start or after a space opens the menu; @ inside an email does not", async () => {
  const { getByRole, queryByRole } = render(h(MentionHarness));
  const input = getByRole("combobox", { name: "Write a comment" });
  await typeAt(input, "mail ravi@iyer.com");
  assert.equal(queryByRole("listbox"), null, "an email address never opens the menu");
  await typeAt(input, "mail ravi@iyer.com @");
  assert.ok(getByRole("listbox", { name: "Mention someone" }));
  await typeAt(input, "");
  await typeAt(input, "@");
  assert.ok(getByRole("listbox", { name: "Mention someone" }));
});

/* MENT-002 (web cap) */

test("MENT-002: the web menu shows at most 6 matches", async () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `a-${i}`, name: `Asha ${i}`, initials: "A" }));
  assert.equal(filterMentionPeople(many, "").length, 6);
  assert.equal(filterMentionPeople(many, "asha").length, 6);
  function Many() {
    const [value, setValue] = useState("");
    return h(MentionInput, { value, mentions: [], people: many, ariaLabel: "Write a comment", onChange: (next) => setValue(next) });
  }
  const { getByRole } = render(h(Many));
  await typeAt(getByRole("combobox", { name: "Write a comment" }), "@as");
  assert.equal(getByRole("listbox").querySelectorAll('[role="option"]').length, 6);
});
