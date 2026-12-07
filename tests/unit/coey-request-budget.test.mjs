import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COEY_REQUEST_BUDGET_BYTES,
  COEY_SOURCES_BUDGET_BYTES,
  conversationHistory,
  fitFileSources,
  jsonBytes,
} from "../../src/domain/coey/conversation-history.ts";

/** Review 7 Dec, finding 4: long or Indic-script discussions grew past the routes' 64 KB body cap. */
const telugu = "కాటలిస్ట్ ".repeat(200); // well over 1,200 characters, ~3 bytes each
const turns = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `${i} ${telugu}` }));

test("without a budget, history keeps its existing shape (server callers are unchanged)", () => {
  const h = conversationHistory(turns);
  assert.equal(h.length, 32);
  assert.ok(jsonBytes(h) > 64 * 1024, "the unbounded history really did exceed the body cap");
});

test("a byte budget drops the oldest turns and keeps the newest exchange", () => {
  const h = conversationHistory(turns, 40 * 1024);
  assert.ok(jsonBytes(h) <= 40 * 1024);
  assert.ok(h.length > 0);
  assert.equal(h.at(-1).content, conversationHistory(turns).at(-1).content);
});

test("three full Indic excerpts are shortened, marked partial, and leave room for history", () => {
  const sources = [1, 2, 3].map((n) => ({ id: `f${n}`, name: `notes${n}.md`, text: "తెలుగు ".repeat(1000).slice(0, 6000), partial: false }));
  assert.ok(jsonBytes(sources) > COEY_SOURCES_BUDGET_BYTES);
  const fitted = fitFileSources(sources);
  assert.ok(jsonBytes(fitted) <= COEY_SOURCES_BUDGET_BYTES);
  assert.equal(fitted.length, 3);
  assert.ok(fitted.every((s) => s.partial));
  const question = "x".repeat(800);
  const budget = COEY_REQUEST_BUDGET_BYTES - jsonBytes({ question, sources: fitted }) - 2048;
  const body = { question, sources: fitted, history: conversationHistory(turns, budget), context: "work", reuse: false };
  assert.ok(jsonBytes(body) < 64 * 1024, `body is ${jsonBytes(body)} bytes`);
});

test("small sources are left untouched", () => {
  const sources = [{ id: "a", name: "a.txt", text: "hello", partial: false }];
  assert.deepEqual(fitFileSources(sources), sources);
});
