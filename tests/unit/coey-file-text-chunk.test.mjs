import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkSegments } from "../../src/domain/coey/file-text/chunk.ts";

test("small text stays one part with its label", () => {
  const r = chunkSegments([{ label: "Page 1", text: "Hello world" }]);
  assert.equal(r.parts.length, 1);
  assert.equal(r.parts[0].label, "Page 1");
  assert.match(r.parts[0].text, /^\[Page 1\]\nHello world/);
  assert.equal(r.truncated, false);
});

test("large files split into bounded parts, capped at maxParts, with the sheet header repeated", () => {
  const rows = Array.from({ length: 2000 }, (_, i) => `row ${i}\tvalue ${i}`).join("\n");
  const r = chunkSegments([{ label: "Sheet: Sales", header: "name\tamount", text: `name\tamount\n${rows}` }], { target: 2000, maxParts: 5 });
  assert.equal(r.parts.length, 5);
  assert.equal(r.truncated, true);
  for (const p of r.parts) assert.ok(p.text.length <= 2000, `part ${p.index} is ${p.text.length}`);
  assert.match(r.parts[1].text, /^\[Sheet: Sales\]\nname\tamount\n/);
});

test("pages pack together and part labels show the range", () => {
  const pages = Array.from({ length: 6 }, (_, i) => ({ label: `Page ${i + 1}`, text: "word ".repeat(150) }));
  const r = chunkSegments(pages, { target: 2000, maxParts: 12 });
  assert.ok(r.parts.length > 1 && r.parts.length < 6);
  assert.equal(r.parts[0].label, "Page 1 – Page 2");
});
