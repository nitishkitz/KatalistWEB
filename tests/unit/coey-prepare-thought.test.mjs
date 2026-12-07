import { test } from "node:test";
import assert from "node:assert/strict";
import { validateThoughtProposal } from "../../server/lib/coey/prepare-thought.ts";
test("draft proposals cannot invent numbers or URLs absent from the discussion", () => {
  const history = [{ role: "user", content: "Visit Mumbai, budget 6000" }];
  assert.equal(
    validateThoughtProposal({ title: "Plan Mumbai visit", description: "Budget 6000" }, history)
      .title,
    "Plan Mumbai visit",
  );
  assert.throws(() =>
    validateThoughtProposal(
      { title: "Book flight for 4500", description: "Confirmed ticket" },
      history,
    ),
  );
  assert.throws(() =>
    validateThoughtProposal(
      { title: "Visit Mumbai", description: "Book https://invented.example" },
      history,
    ),
  );
});
test("proposal is data only, bounded and cannot declare creation success", () => {
  assert.throws(() =>
    validateThoughtProposal({ title: "Done", description: "I have booked your flight" }, []),
  );
  assert.throws(() => validateThoughtProposal({ title: "A".repeat(501), description: "" }, []));
  const p = validateThoughtProposal(
    { title: "Read the proposal", description: "Confirm the venue", assignee: "invented" },
    [],
  );
  assert.deepEqual(Object.keys(p).sort(), ["description", "title"]);
});

test("recipient and deadline suggestions require explicit user evidence", () => {
  const history = [
    { role: "user", content: "Discuss a trip" },
    { role: "assistant", content: "Sudheer could help by 2026-12-04." },
  ];
  const people = [{ id: "s", name: "Sudheer" }];
  const result = validateThoughtProposal(
    {
      title: "Plan trip",
      description: "Discuss options",
      assigneeProfileId: "s",
      dueDate: "2026-12-04",
    },
    history,
    people,
  );
  assert.equal(result.assigneeProfileId, undefined);
  assert.equal(result.dueDate, undefined);
  assert.equal(validateThoughtProposal({title:'Plan',description:'',ownerImportance:'now'},history).ownerImportance,undefined);
  assert.equal(validateThoughtProposal({title:'Plan',description:'',ownerImportance:'now'},[{role:'user',content:'Set pace to now'}]).ownerImportance,'now');
  const grounded = validateThoughtProposal(
    {
      title: "Plan trip",
      description: "Discuss options",
      assigneeProfileId: "s",
      dueDate: "2026-12-04",
    },
    [{ role: "user", content: "Assign Sudheer. Deadline 2026-12-04." }],
    people,
  );
  assert.equal(grounded.assigneeProfileId, "s");
  assert.equal(grounded.dueDate, "2026-12-04");
});

test("the suggested assignee must be named as a whole word; a self label never verifies (review 7 Dec, finding 12)", () => {
  const people = [{ id: "raj", name: "Raj" }, { id: "rajesh", name: "Rajesh" }, { id: "me", name: "Me" }];
  const proposal = (assigneeProfileId) => ({ title: "Send the deck", description: "", assigneeProfileId });
  const wroteRajesh = [{ role: "user", content: "Rajesh should send the deck" }];
  assert.equal(validateThoughtProposal(proposal("raj"), wroteRajesh, people).assigneeProfileId, undefined, "Raj is not Rajesh");
  assert.equal(validateThoughtProposal(proposal("rajesh"), wroteRajesh, people).assigneeProfileId, "rajesh");
  assert.equal(validateThoughtProposal(proposal("raj"), [{ role: "user", content: "Ask Raj, please." }], people).assigneeProfileId, "raj");
  assert.equal(validateThoughtProposal(proposal("me"), [{ role: "user", content: "remind me to send the deck" }], people).assigneeProfileId, undefined);
});
