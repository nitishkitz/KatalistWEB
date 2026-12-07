import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { createElement as h } from "react";
import { cleanup, render } from "@testing-library/react";
import { extractLinks, splitLinks, toSafeHref } from "@/lib/linkify";
import { initialsOf } from "@/features/code-activity/format";
import { PersonAvatar } from "@/components/katalist/PersonAvatar";

// Catalogue 07 §5 (TEXT) and §6 (INJ): Unicode in names and text, and safe links on web.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(cleanup);

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const root = new URL("../../", import.meta.url).pathname;

// ── XC-INJ-001: only http(s) becomes a link ─────────────────────────────────
test("XC-INJ-001: javascript:, data:, vbscript: and file: URLs never become an href", () => {
  for (const bad of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
  ]) {
    // toSafeHref prefixes "https://" to scheme-less candidates, so the only acceptable results are
    // null or an http(s) URL; the original scheme must never survive.
    const href = toSafeHref(bad);
    assert.ok(href === null || /^https?:\/\//.test(href), `${bad} -> ${href}`);
    if (href) assert.notEqual(new URL(href).protocol.replace(":", ""), bad.split(":")[0].toLowerCase());
    assert.deepEqual(
      splitLinks(`see ${bad} now`).filter((s) => s.kind === "link"),
      [],
      `${bad} must stay plain text`,
    );
  }
});

test("XC-INJ-001: URLs that carry a user name or password are not linked", () => {
  assert.equal(toSafeHref("https://user:pass@example.com/"), null);
  assert.equal(toSafeHref("https://katalist.app@evil.example/"), null);
});

test("XC-INJ-001: https and www links are kept, and trailing punctuation stays outside the link", () => {
  assert.equal(toSafeHref("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(toSafeHref("www.example.com"), "https://www.example.com/");
  const segments = splitLinks("Read https://example.com/doc).");
  assert.deepEqual(segments, [
    { kind: "text", text: "Read " },
    { kind: "link", text: "https://example.com/doc", href: "https://example.com/doc" },
    { kind: "text", text: ")." },
  ]);
});

test("XC-INJ-001: an HTML payload around a link stays text and the link is only the URL", () => {
  const links = extractLinks('<a href="javascript:alert(1)">https://example.com/x</a>');
  assert.deepEqual(links, ["https://example.com/x"]);
});

// ── XC-TEXT-013: scripts around a link are untouched ────────────────────────
test("XC-TEXT-013: emoji, Hindi, Telugu and Arabic text around a URL is kept exactly as typed", () => {
  const text = "देखो 👩🏽‍💻 https://example.com/a చూడండి مرحبا";
  const segments = splitLinks(text);
  assert.equal(segments.map((s) => s.text).join(""), text, "joining the segments gives back the original text");
  assert.deepEqual(segments.filter((s) => s.kind === "link").map((s) => s.text), ["https://example.com/a"]);
});

// ── XC-TEXT-009 / 012: initials ─────────────────────────────────────────────
test("XC-TEXT-009: initialsOf never returns half of an emoji", () => {
  for (const name of ["😀 Ravi", "Ravi 😀", "👩🏽‍💻", "🇮🇳 India Team"]) {
    const initials = initialsOf(name);
    assert.ok(!LONE_SURROGATE.test(initials), `${JSON.stringify(name)} gave a broken character: ${JSON.stringify(initials)}`);
  }
});

test("XC-TEXT-009: initialsOf keeps Devanagari and Telugu letters whole and still handles Latin names", () => {
  assert.equal(initialsOf("Riya Menon"), "RM");
  const hindi = initialsOf("श्रेया पटेल");
  assert.ok(hindi.startsWith("श") && hindi.includes("प"), hindi);
  const telugu = initialsOf("సాయి కృష్ణ");
  assert.ok(telugu.startsWith("స") && telugu.includes("క"), telugu);
});

test("XC-TEXT-009: PersonAvatar shows whole characters for a name that starts with an emoji", () => {
  const { container } = render(h(PersonAvatar, { name: "😀 Ravi", size: 32 }));
  const text = container.textContent ?? "";
  assert.ok(!LONE_SURROGATE.test(text), `avatar text has a broken character: ${JSON.stringify(text)}`);
});

test("XC-TEXT-012: PersonAvatar for an empty name does not show another person's initial", () => {
  const { container } = render(h(PersonAvatar, { name: "", size: 32 }));
  const text = (container.textContent ?? "").trim();
  assert.ok(!["P", "PS"].includes(text), `an unnamed person is shown as Priya ("${text}")`);
});

test("XC-TEXT-009: PersonAvatar keeps a Telugu initial whole", () => {
  const { container } = render(h(PersonAvatar, { name: "సాయి కృష్ణ", size: 32 }));
  const text = container.textContent ?? "";
  assert.ok(text.startsWith("స"), text);
  assert.ok(!LONE_SURROGATE.test(text));
});

// ── XC-INJ-003: source guard against raw HTML sinks ─────────────────────────
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

test("XC-INJ-003: no source file in src/ writes raw HTML (dangerouslySetInnerHTML, innerHTML =, insertAdjacentHTML, document.write)", () => {
  const offenders = [];
  for (const file of walk(join(root, "src"))) {
    const src = readFileSync(file, "utf8");
    if (/dangerouslySetInnerHTML|\.innerHTML\s*=(?!=)|insertAdjacentHTML|document\.write\(/.test(src)) offenders.push(file.slice(root.length));
  }
  assert.deepEqual(offenders, []);
});

test("XC-INJ-005: call presence accepts a shared document URL only when it is http(s) (source)", () => {
  const src = readFileSync(join(root, "src/features/calls/call-room.ts"), "utf8");
  assert.match(
    src,
    /const docUrl = typeof state\.docUrl === "string" && \/\^https\?:\\\/\\\/\/i\.test\(state\.docUrl\) \? state\.docUrl : null;/,
    "normalizeState must keep the http(s) check on remote docUrl",
  );
});
