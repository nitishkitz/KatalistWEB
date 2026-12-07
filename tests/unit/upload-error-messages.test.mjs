import assert from "node:assert/strict";
import { test, afterEach } from "node:test";
import { describeUploadError, MAX_UPLOAD_BYTES } from "../../src/lib/upload-errors.ts";

/** Catalogue 06 UPL-ALL-005: every upload error is turned into a message that names its cause. */
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
function setOnline(value) {
  Object.defineProperty(globalThis, "navigator", { value: { onLine: value }, configurable: true, writable: true });
}
afterEach(() => { if (realNavigator) Object.defineProperty(globalThis, "navigator", realNavigator); setOnline(true); });

test("UPL-ALL-005: offline wins over every other cause", () => {
  setOnline(false);
  assert.equal(describeUploadError(Object.assign(new Error("anything"), { statusCode: 413 })), "You appear to be offline. Reconnect and retry.");
});

test("UPL-ALL-005 / UPL-CHAT-010: a dropped connection says Network error while uploading", () => {
  setOnline(true);
  for (const message of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) {
    assert.equal(describeUploadError(new Error(message)), "Network error while uploading. Check your connection and retry.", message);
  }
});

test("UPL-ALL-005: a 413 or a Storage size message says the file is too large", () => {
  setOnline(true);
  assert.equal(describeUploadError({ statusCode: "413", message: "x" }), "That file is larger than the allowed upload size.");
  assert.equal(describeUploadError(new Error("The object exceeded the maximum allowed size")), "That file is larger than the allowed upload size.");
  assert.equal(describeUploadError(new Error("Payload too large")), "That file is larger than the allowed upload size.");
});

test("UPL-ALL-005: a 415 or a MIME message says the type is not supported", () => {
  setOnline(true);
  assert.equal(describeUploadError({ status: 415 }), "That file type is not supported.");
  assert.equal(describeUploadError(new Error("mime type image/svg+xml is not supported")), "That file type is not supported.");
});

test("UPL-ALL-005: a missing bucket says storage is not set up", () => {
  setOnline(true);
  assert.equal(describeUploadError(new Error("Bucket not found")), "File storage is not set up for this workspace. Contact support.");
});

test("UPL-ALL-005: 401, 403, row-level security and JWT errors say there is no permission", () => {
  setOnline(true);
  const expected = "You do not have permission to upload here. Sign in again or ask the owner for access.";
  assert.equal(describeUploadError({ statusCode: 403, message: "x" }), expected);
  assert.equal(describeUploadError({ status: 401 }), expected);
  assert.equal(describeUploadError(new Error("new row violates row-level security policy")), expected);
  assert.equal(describeUploadError(new Error("jwt expired")), expected);
});

test("UPL-ALL-005: a 409 or 'already exists' says to rename and retry", () => {
  setOnline(true);
  assert.equal(describeUploadError({ statusCode: 409 }), "A file with that name already exists. Rename it and retry.");
  assert.equal(describeUploadError(new Error("The resource already exists")), "A file with that name already exists. Rename it and retry.");
});

test("UPL-ALL-005: otherwise the server message, then the fallback, is shown", () => {
  setOnline(true);
  assert.equal(describeUploadError(new Error("Disk quota exceeded")), "Disk quota exceeded");
  assert.equal(describeUploadError({}), "The file could not be uploaded.");
  assert.equal(describeUploadError(null, "Couldn't share that document."), "Couldn't share that document.");
  assert.equal(describeUploadError("plain text"), "plain text");
});

test("UPL-ALL-006: the shared web upload cap is 50 MB", () => {
  assert.equal(MAX_UPLOAD_BYTES, 50 * 1024 * 1024);
});
