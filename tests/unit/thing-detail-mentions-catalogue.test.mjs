import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InteractionBlockerProvider } from "@/components/katalist/InteractionBlockerProvider";

/**
 * Catalogue 02 (Court and Things): web @mention candidates on a Thing
 * (MENT-003) and the mention ids a comment sends (MENT-004). Renders the
 * REAL ThingDetailContent with the same collaborator stubs as
 * thing-detail-comment-draft.test.mjs; only the post mutation is captured.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ME = { id: "actor-me", actorId: "actor-me", profileId: "profile-1", name: "Mira Self", initials: "MS" };
const OWNER = { id: "actor-owen", actorId: "actor-owen", profileId: "profile-owen", name: "Owen Lee", initials: "OL" };
const HOLDER = { id: "actor-hana", actorId: "actor-hana", profileId: "profile-hana", name: "Hana Ito", initials: "HI" };
const CREATOR = { id: "actor-cara", actorId: "actor-cara", profileId: "profile-cara", name: "Cara Diaz", initials: "CD" };
const LIST_MEMBER = { id: "actor-lina", actorId: "actor-lina", profileId: "profile-lina", name: "Lina Park", initials: "LP", listMember: true };
const NOT_ON_THING = { id: "actor-nora", actorId: "actor-nora", profileId: "profile-nora", name: "Nora Quinn", initials: "NQ" };
const PEOPLE = [LIST_MEMBER, NOT_ON_THING, { ...ME, listMember: true }];
const mutations = [];

mock.module("@/features/court/use-court", { namedExports: { useCourt: () => ({ myActorId: "actor-me" }) } });
mock.module("@/hooks/useSession", { namedExports: { getStoredDemoSession: () => null, useSession: () => ({ user: { id: "profile-1" } }) } });
mock.module("@/features/things/use-thing", { namedExports: { useThing: () => ({ thing: null, isLoading: false }) } });
mock.module("@/features/things/use-thing-comments", {
  namedExports: {
    useThingComments: () => ({
      comments: [],
      activity: [],
      post: {
        isPending: false,
        mutate: (vars, opts) => { mutations.push(vars); },
      },
    }),
  },
});
mock.module("@/features/people/use-assignable", { namedExports: { useAssignablePeople: () => PEOPLE } });
mock.module("@/features/people/directory", {
  namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null },
});
mock.module("@/features/buckets/use-buckets", {
  namedExports: { useBuckets: () => ({ buckets: [], preview: false }) },
});
mock.module("@/features/things/local-state", { namedExports: { getSnoozedUntil: () => null, getBucketRefs: () => [] } });
mock.module("@/features/things/use-local-version", { namedExports: { useLocalVersion: () => 0 } });
mock.module("@/features/things/read-state", { namedExports: { markThingAsRead: () => {} } });
mock.module("@/lib/session-mode", { namedExports: { isPreviewSession: () => false, isPreviewMode: () => false } });
mock.module("@/lib/file-utils", { namedExports: { processFileForUpload: async (f) => ({ id: f.name, name: f.name, type: "other" }) } });
mock.module("@/features/things/attachments", { namedExports: { uploadThingAttachment: async () => ({ id: "x", name: "x", type: "other" }) } });
// Keep the real claim/release helpers so this mock cannot drift from the module it replaces.
const realQueryUpdates = await import("@/features/things/query-updates");
mock.module("@/features/things/query-updates", { namedExports: { ...realQueryUpdates, withOptimisticPatch: (_qc, _id, _patch, fn) => fn, cancelThingReads: async () => {} } });
mock.module("@/features/things/personal-shred", { namedExports: { invalidatePersonalSurfaces: async () => {} } });
mock.module("@/features/things/rpc", {
  namedExports: { rpcUnsnoozeThing: async () => {}, rpcSetOwnerImportance: async () => {},
    rpcSnoozeThing: async () => {},
    rpcSetMyCourtLane: async () => {},
    isUuid: () => true,
    rpcAddThingFile: async () => {},
    rpcAddToBucket: async () => {},
    rpcAssignOutsideKatalist: async () => ({ path: "/bridge/x" }),
    rpcCancelThing: async () => {},
    rpcCatchThing: async () => {},
    rpcCatchAndStart: async () => {},
    rpcNudgeThing: async () => {},
    rpcReopenThing: async () => {},
    rpcRemoveFromBucket: async () => {},
    rpcReassignThing: async () => {},
    rpcSetDue: async () => {},
    rpcSetPersonalPace: async () => {},
    rpcSetWorkStatus: async () => {},
    rpcShred: async () => {},
    rpcSortThing: async () => {},
  },
});

const { ThingDetailContent } = await import("@/features/things/ThingDetailContent");

afterEach(() => {
  cleanup();
  mutations.length = 0;
});

function makeThing(overrides = {}) {
  return {
    id: "thing-a",
    title: "Quarterly figures",
    creator: CREATOR,
    owner: OWNER,
    assignee: HOLDER,
    acknowledgement: "caught",
    workStatus: "under_progress",
    ownerImportance: "next",
    personalPace: "next",
    dueAt: null,
    dueHasTime: false,
    context: "work",
    listId: "list-1",
    listName: "Finance",
    cancelledAt: null,
    sortedAt: null,
    caughtAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function renderDetail(thing = makeThing()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const view = render(h(InteractionBlockerProvider, null, h(QueryClientProvider, { client: qc }, h(ThingDetailContent, { initialThing: thing }))));
  const input = view.getByPlaceholderText(/^Write a comment…/);
  return { ...view, input, qc };
}

async function type(input, text) {
  await act(async () => {
    input.focus();
    fireEvent.change(input, { target: { value: text, selectionStart: text.length } });
  });
}

const optionNames = (getByRole) =>
  [...getByRole("listbox", { name: "Mention someone" }).querySelectorAll('[role="option"]')].map((o) => o.querySelector("span.truncate").textContent.trim());

async function submit(input) {
  await act(async () => {
    fireEvent.submit(input.closest("form"));
  });
}

/* MENT-003 (web) */

test("MENT-003: web mention candidates are the owner, holder, creator and List members", async () => {
  const { input, getByRole } = renderDetail();
  await type(input, "@");
  const names = optionNames(getByRole);
  for (const expected of ["Owen Lee", "Hana Ito", "Cara Diaz", "Lina Park"]) {
    assert.ok(names.includes(expected), `${expected} should be mentionable (got ${names.join(", ")})`);
  }
});

test("MENT-003: people who are neither on the Thing nor in its List are not candidates", async () => {
  const { input, getByRole } = renderDetail();
  await type(input, "@");
  assert.equal(optionNames(getByRole).includes("Nora Quinn"), false);
});

test("MENT-003: you are never offered to yourself, even as creator and List member", async () => {
  const { input, getByRole } = renderDetail(makeThing({ creator: ME }));
  await type(input, "@");
  const names = optionNames(getByRole);
  assert.equal(names.includes("Mira Self"), false, `yourself must not be offered (got ${names.join(", ")})`);
  assert.ok(names.includes("Owen Lee"));
});

/* MENT-004 (web) */

test("MENT-004: choosing a person inserts the label and the comment sends that mention id", async () => {
  const { input } = renderDetail();
  await type(input, "@ow");
  await act(async () => fireEvent.keyDown(input, { key: "Enter" }));
  assert.equal(input.value, "@Owen Lee ");
  await type(input, "@Owen Lee please check");
  await submit(input);
  assert.equal(mutations.length, 1);
  assert.equal(mutations[0].body, "@Owen Lee please check");
  assert.deepEqual(mutations[0].mentionIds, ["actor-owen"]);
});

test("MENT-004: editing the label text away drops that mention id", async () => {
  const { input } = renderDetail();
  await type(input, "@ow");
  await act(async () => fireEvent.keyDown(input, { key: "Enter" }));
  assert.equal(input.value, "@Owen Lee ");
  // Delete "ee" from the inserted label: the text no longer names the person.
  await type(input, "@Owen L please check");
  await submit(input);
  assert.equal(mutations.length, 1);
  assert.equal(mutations[0].mentionIds, undefined, "a broken label must not still notify the person");
});
