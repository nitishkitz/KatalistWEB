import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivityTimeline, eventStyle, groupTimeline } from "../../src/features/things/components/ActivityTimeline.tsx";

const events = [
  { id: "1", event: "file_added", at: "2026-11-30T10:08:00Z" },
  { id: "2", event: "caught", at: "2026-12-01T10:08:00Z" },
  { id: "3", event: "created", at: "2026-11-30T10:08:00Z" },
];

test("activity reads newest first, grouped by day, with Created last on a timestamp tie", () => {
  const groups = groupTimeline(events);
  assert.deepEqual(groups.flatMap((g) => g.items.map((e) => e.event)), ["caught", "file_added", "created"]);
  assert.equal(groups.length, 2);
});

test("event names become readable labels, and unknown events still read cleanly", () => {
  assert.equal(eventStyle("file_added").label, "File added");
  assert.equal(eventStyle("work_status_changed").label, "Status changed");
  assert.equal(eventStyle("something_new").label, "Something new");
});

test("the timeline renders labels, times and the load-older control", () => {
  const html = renderToStaticMarkup(createElement(ActivityTimeline, {
    events, hasMore: true, olderError: false, loadingOlder: false, onLoadOlder: () => {}, error: false,
  }));
  assert.match(html, /Activity timeline/);
  assert.match(html, />Caught</);
  assert.match(html, />File added</);
  assert.match(html, /Load older activity/);
  assert.doesNotMatch(html, /file added</);
});
