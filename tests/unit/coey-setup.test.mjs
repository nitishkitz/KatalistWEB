import assert from "node:assert/strict";
import { test } from "node:test";
import { isSetupRequest } from "../../src/domain/coey/setup-request.ts";
import { leaveOutUnresolved, nextSetupQuestion, sanitizePreviousPlan, validateSetupPlan } from "../../src/domain/coey/setup-plan.ts";

const people = [
  { id: "p-ravi", name: "Ravi Kumar", connected: true },
  { id: "p-priya", name: "Priya Shah", connected: true },
  { id: "p-asha", name: "Asha Rao", connected: false },
];
const now = Date.parse("2026-12-11T10:00:00Z");
const userText = "make a list BRD Review, add @Ravi @Priya as collaborators and @Asha view only, toss everyone go through the BRD, schedule a call at 9pm tomorrow";
const ctx = { people, userText, timezone: "Asia/Kolkata", now, previous: null };

test("setup prompts are detected; ordinary work is not", () => {
  for (const line of ["make a list BRD Review", "Create a bucket for tax papers", "please set up a new list for the launch", "start a list called Hiring"])
    assert.equal(isSetupRequest(line), true, line);
  for (const line of ["make a list of vendors by Friday", "add milk to my list", "what is in the bucket", "Ravi send the price list"])
    assert.equal(isSetupRequest(line), false, line);
});

test("a full List prompt resolves people, roles and the meeting", () => {
  const plan = validateSetupPlan({
    target: "list", name: "BRD Review",
    members: [{ mention: "Ravi", role: "collaborator" }, { mention: "Priya", role: "collaborator" }, { mention: "Asha", role: "view_only" }, { mention: "Ghost", role: "collaborator" }],
    thing: { title: "Go through the BRD" },
    meeting: { title: null, start: "2026-12-12T21:00", minutes: null },
  }, ctx);
  assert.deepEqual(plan.members.map((m) => m.profileId), ["p-ravi", "p-priya"]);
  assert.deepEqual(plan.unresolved, [{ mention: "Asha", reason: "not_connected" }]);
  assert.equal(plan.meeting.startsAt, "2026-12-12T15:30:00.000Z");
  assert.equal(plan.meeting.endsAt, "2026-12-12T16:00:00.000Z");
  assert.equal(nextSetupQuestion(plan).kind, "people");
  const kept = leaveOutUnresolved(plan);
  assert.equal(nextSetupQuestion(kept).kind, "cover");
  assert.equal(nextSetupQuestion({ ...kept, cover: "skip" }).kind, "confirm");
});

test("past meetings, missing names and Bucket members are refused", () => {
  const plan = validateSetupPlan({ target: "list", name: null, meeting: { start: "2026-12-10T21:00" } }, ctx);
  assert.equal(plan.meeting, null);
  assert.equal(nextSetupQuestion(plan).kind, "name");
  const bucket = validateSetupPlan({ target: "bucket", name: "Tax", members: [{ mention: "Ravi" }], meeting: { start: "2026-12-12T21:00" } }, ctx);
  assert.deepEqual(bucket.members, []);
  assert.equal(bucket.meeting, null);
  assert.equal(bucket.notes.length, 1);
  assert.equal(nextSetupQuestion(bucket).kind, "confirm");
});

test("a returned plan cannot smuggle in ids", () => {
  const prev = sanitizePreviousPlan({ target: "list", name: "X", cover: "chosen", members: [{ profileId: "evil", name: "Ravi", role: "view_only" }], leftOut: ["Asha"] });
  assert.equal(prev.members[0].profileId, "");
  const plan = validateSetupPlan({ target: "list", name: "X", members: [{ mention: "Asha", role: "collaborator" }] }, { ...ctx, previous: prev });
  assert.deepEqual(plan.unresolved, []);
  assert.equal(plan.cover, "chosen");
});
