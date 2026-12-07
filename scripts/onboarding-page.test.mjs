import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * G01 → product tour: the full-page onboarding carousel was replaced by the
 * in-app spotlight tour (src/features/tour). /onboarding stays as an
 * authenticated entry point that opens Court with the tour running, and the
 * tour's closing card keeps the real "Find people" Contacts flow.
 */
const onboarding = readFileSync(new URL("../src/routes/onboarding.tsx", import.meta.url), "utf8");
const team = readFileSync(new URL("../src/routes/team.tsx", import.meta.url), "utf8");
const provider = readFileSync(new URL("../src/features/tour/TourProvider.tsx", import.meta.url), "utf8");
const overlay = readFileSync(new URL("../src/features/tour/TourOverlay.tsx", import.meta.url), "utf8");

test("an unauthenticated visitor is routed to sign in before the tour can start", () => {
  assert.match(onboarding, /if\s*\(!session\)\s*\{\s*navigate\(\{\s*to:\s*"\/auth",\s*search:\s*\{\s*redirect:\s*"\/onboarding"/s);
  const authIdx = onboarding.search(/to:\s*"\/auth"/);
  const tourIdx = onboarding.search(/requestTour\(/);
  assert.ok(authIdx > 0 && tourIdx > authIdx, "sign-in check runs before the tour request");
});

test("/onboarding opens the Court tour in place of its own history entry", () => {
  assert.match(onboarding, /requestTour\("court",\s*\{\s*source:\s*"link",\s*mode:\s*"restart",\s*replace:\s*true\s*\}\)/);
  assert.doesNotMatch(onboarding, /kicker:/, "the old carousel steps are gone");
});

test("Find people still opens the real Contacts flow, and is a distinct action from Done", () => {
  assert.match(provider, /navigate\(\{\s*to:\s*"\/team",\s*search:\s*\{\s*openContacts:\s*true/s);
  const findIdx = overlay.search(/>\s*Find people\s*</);
  const doneIdx = overlay.search(/>\s*Done\s*</);
  assert.ok(findIdx > 0 && doneIdx > findIdx);
  assert.doesNotMatch(overlay, /I need your contacts/i);
});

test("team.tsx accepts an openContacts search param so an external link can arrive with Contacts already open", () => {
  assert.match(team, /validateSearch/);
  assert.match(team, /openContacts/);
  assert.match(team, /useState\(Boolean\(openContactsOnArrival\)\)/);
});
