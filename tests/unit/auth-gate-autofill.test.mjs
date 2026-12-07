import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const gateStyles = readFileSync(
  new URL("../../src/features/auth/gate/auth-gate.css", import.meta.url),
  "utf8",
);

test("browser autofill keeps the auth input visually consistent with its field", () => {
  assert.match(gateStyles, /\.kg-well (?:input|:is\(input, select\)):-webkit-autofill/);
  assert.match(gateStyles, /-webkit-text-fill-color: var\(--kg-ink\)/);
  assert.match(gateStyles, /-webkit-box-shadow: 0 0 0 1000px #f0e2d5 inset/);
});
