import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHarness } from "../../support/supabase-rls-harness.mjs";

/**
 * Catalogue 06 (file uploads), cross-bucket rules: which buckets the migrations create, whether they
 * are public, and which server-side size and type limits they carry. The Storage API enforces
 * `file_size_limit` and `allowed_mime_types`; this checks that the migrations set them (PGlite cannot
 * run the Storage API itself).
 */
const MiB = 1024 * 1024;

/** Client caps the apps already enforce; the server limit must not be looser than these. */
const CLIENT_CAP = {
  avatars: 5 * MiB, // proposed (no client cap today; decision needed, catalogue UPL-AVA-003)
  "profile-covers": 2 * MiB,
  "list-chat": 50 * MiB,
  "list-covers": 5 * MiB,
  "hub-files": 50 * MiB,
  "thing-attachments": 20 * MiB,
  "bucket-note-files": 200 * MiB,
  "design-covers": 5 * MiB,
  "qa-evidence": 25 * MiB,
};
const ALL = Object.keys(CLIENT_CAP);
const IMAGE_BUCKETS = ["avatars", "profile-covers", "list-covers", "design-covers"];
const RASTER = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

let h;
let rows;
before(async () => {
  h = await createHarness();
  rows = new Map((await h.asAdmin((s) => s.query("SELECT id, public, file_size_limit, allowed_mime_types FROM storage.buckets"))).map((r) => [r.id, r]));
});
after(async () => { await h?.close(); });

test("UPL-ALL-001: every bucket the apps upload to is created by a migration", () => {
  const missing = ALL.filter((id) => !rows.has(id));
  assert.deepEqual(missing, [], `buckets with no creating migration: ${missing.join(", ")}`);
});

test("UPL-ALL-002: only avatars and profile-covers are public; every other bucket is private", () => {
  for (const id of ALL) {
    const row = rows.get(id);
    if (!row) continue; // reported by UPL-ALL-001
    assert.equal(row.public, id === "avatars" || id === "profile-covers", `${id}.public`);
  }
});

test("UPL-ALL-003: every user-writable bucket has a server size limit no looser than the client cap", () => {
  const problems = [];
  for (const id of ALL) {
    const row = rows.get(id);
    if (!row) { problems.push(`${id}: bucket missing`); continue; }
    const limit = row.file_size_limit == null ? null : Number(row.file_size_limit);
    if (limit == null) problems.push(`${id}: no file_size_limit`);
    else if (limit > CLIENT_CAP[id]) problems.push(`${id}: limit ${limit} > client cap ${CLIENT_CAP[id]}`);
  }
  assert.deepEqual(problems, []);
});

test("UPL-PCOV-002: profile-covers is limited to exactly 2 MiB on the server", () => {
  assert.equal(Number(rows.get("profile-covers")?.file_size_limit), 2 * MiB);
});

test("UPL-ALL-004: image buckets accept only raster image types (no SVG, HTML or any-type)", () => {
  const problems = [];
  for (const id of IMAGE_BUCKETS) {
    const row = rows.get(id);
    if (!row) { problems.push(`${id}: bucket missing`); continue; }
    const types = row.allowed_mime_types;
    if (!types || types.length === 0) { problems.push(`${id}: no allowed_mime_types (any type accepted)`); continue; }
    for (const t of types) if (!RASTER.has(t)) problems.push(`${id}: allows ${t}`);
  }
  assert.deepEqual(problems, []);
});

test("UPL-PCOV-003: profile-covers allows only JPEG, PNG and WebP", () => {
  assert.deepEqual([...(rows.get("profile-covers")?.allowed_mime_types ?? [])].sort(), ["image/jpeg", "image/png", "image/webp"]);
});

test("UPL-LCOV-003: list-covers exists with an image-only type list", () => {
  const row = rows.get("list-covers");
  assert.ok(row, "list-covers bucket is not created by any migration");
  assert.ok(row.allowed_mime_types?.length, "list-covers has no allowed_mime_types");
  assert.ok(!row.allowed_mime_types.includes("image/svg+xml"), "SVG covers must be refused");
});

test("UPL-THING-002: thing-attachments exists with the 20 MiB limit the database rows enforce", () => {
  const row = rows.get("thing-attachments");
  assert.ok(row, "thing-attachments bucket is not created by any migration");
  assert.equal(Number(row.file_size_limit), 20 * MiB);
});
