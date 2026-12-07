/**
 * Demo-mode workspace for Arjun Mehta (Product Designer): roughly six months
 * of lived-in history across Court, Lists, Buckets, chats, call history,
 * comments and notifications.
 *
 * Preview sessions only. Everything here is additive: no existing fixture row
 * is changed, every id is new, and all dates are relative to "now" so the
 * history keeps reading as "the last six months" whenever the demo is opened.
 *
 * Images live in public/demo/arjun and are shown as attachments only.
 */
import type { Person, Thing, ThingFile } from "@/domain/thing";
import type { BucketCard } from "@/features/buckets/fixtures";
import type { ListMember, ListRole, ListRow } from "@/features/lists/fixtures";
import type { ChatAttachment } from "@/features/lists/use-list-messages";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = () => Date.now();

/** An instant `d` days, `h` hours and `m` minutes in the past. */
const ago = (d: number, h = 0, m = 0) => new Date(now() - d * DAY - h * HOUR - m * 60_000).toISOString();
/** A calendar day offset at a fixed local hour (negative = past). */
const dayAt = (offsetDays: number, hour = 9, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};

// ── People ────────────────────────────────────────────────────────────────
const AVATAR: Record<string, string> = {
  "p-priya": "/avatars/priya.jpg",
  "p-arjun": "/avatars/arjun.jpg",
  "p-rahul": "/avatars/rahul.jpg",
  "p-sai": "/avatars/sai.jpg",
  "p-sarah": "/avatars/sarah.jpg",
  "p-mike": "/avatars/mike.jpg",
  "p-neha": "/avatars/neha.jpg",
  "p-sudheer": "/avatars/sudheer.jpg",
};
const mk = (id: string, name: string): Person => ({
  id,
  name,
  initials: name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase(),
  avatarUrl: AVATAR[id] ?? null,
});
const P = {
  arjun: mk("p-arjun", "Arjun Mehta"),
  priya: mk("p-priya", "Priya Sharma"),
  rahul: mk("p-rahul", "Rahul Mehta"),
  sai: mk("p-sai", "Sai"),
  sarah: mk("p-sarah", "Sarah Kapoor"),
  mike: mk("p-mike", "Mike Fernandes"),
  neha: mk("p-neha", "Neha Rao"),
  nithesh: mk("p-nithesh", "Nithesh"),
  sudheer: mk("p-sudheer", "Sudheer"),
  rohit: mk("p-rohit", "Rohit"),
};
type Who = keyof typeof P;

// ── Images (copied into public/demo/arjun) ────────────────────────────────
const IMG = (file: string) => `/demo/arjun/${file}`;
const file = (id: string, name: string, img: string, sizeLabel: string): ThingFile => ({
  id,
  name,
  type: "jpg",
  url: IMG(img),
  sizeLabel,
  mimeType: "image/jpeg",
});
const chatImage = (img: string, name: string, size: number): ChatAttachment => ({
  key: `demo/arjun/${img}`,
  name,
  mime: "image/jpeg",
  size,
  url: IMG(img),
});

const F = {
  court: file("af-court", "Court-v2.jpg", "design-court.jpg", "124 KB"),
  buckets: file("af-buckets", "Buckets-overview.jpg", "design-buckets.jpg", "100 KB"),
  variants: file("af-variants", "Home-variants.jpg", "design-variants.jpg", "180 KB"),
  signin: file("af-signin", "Sign-in-QR.jpg", "design-signin.jpg", "142 KB"),
  board: file("af-board", "System-board.jpg", "design-system-board.jpg", "202 KB"),
  leave: file("af-leave", "Leave-management.jpg", "leave-management.jpg", "25 KB"),
  decor: file("af-decor", "Decor-references.jpg", "decor-app.jpg", "85 KB"),
  posters: file("af-posters", "Campaign-posters.jpg", "campaign-posters.jpg", "262 KB"),
  notes: file("af-notes", "Field-notes.jpg", "field-notes.jpg", "179 KB"),
  truck: file("af-truck", "Delivery-truck.jpg", "delivery-truck.jpg", "86 KB"),
  island: file("af-island", "Supply-chain-island.jpg", "supply-island.jpg", "206 KB"),
  flatA: file("af-flat-a", "Flat-A-balconies.jpg", "apartment-balconies.jpg", "113 KB"),
  flatB: file("af-flat-b", "Flat-B-stone-facade.jpg", "apartment-stone.jpg", "18 KB"),
};

// ── Things ────────────────────────────────────────────────────────────────
function thing(p: Partial<Thing> & Pick<Thing, "id" | "title"> & { from: Who }): Thing {
  const { from, ...rest } = p;
  return {
    creator: P[from],
    owner: P[from],
    assignee: P.arjun,
    acknowledgement: "caught",
    workStatus: "not_started",
    ownerImportance: "next",
    personalPace: "next",
    dueAt: null,
    dueHasTime: false,
    context: "work",
    listId: null,
    listName: null,
    cancelledAt: null,
    sortedAt: null,
    caughtAt: ago(1),
    updatedAt: ago(0, 2),
    createdAt: ago(3),
    ...rest,
  };
}

const L = {
  redesign: { listId: "a-redesign", listName: "Mobile App Redesign" },
  system: { listId: "a-system", listName: "Design System 2.0" },
  research: { listId: "a-research", listName: "Customer Research Sprint" },
  onboarding: { listId: "a-onboarding", listName: "Onboarding Flow v3" },
  brand: { listId: "a-brand", listName: "Brand Refresh" },
  flat: { listId: "a-flat", listName: "New Flat Hunt" },
  decor: { listId: "a-decor", listName: "Flat Decor Ideas" },
};

/** Things Arjun holds today, from other people: Now, Next and Later. */
const heldWork: Thing[] = [
  // NOW
  thing({ id: "aj-now-1", title: "Review Rahul's checkout flow wireframes", from: "rahul", ...L.redesign, ownerImportance: "now", personalPace: "now", workStatus: "under_progress", dueAt: dayAt(0, 15), dueHasTime: true, createdAt: ago(2), caughtAt: ago(1, 20), description: "Rahul reworked the checkout steps after the usability round. Check the address step, the empty-cart state and the error copy, then leave notes against each frame before the 3 PM sync.", files: [F.court, F.variants], attachmentCount: 2 }),
  thing({ id: "aj-now-2", title: "Approve final onboarding illustrations", from: "priya", ...L.onboarding, ownerImportance: "now", personalPace: "now", dueAt: dayAt(0, 17, 30), dueHasTime: true, createdAt: ago(1, 4), files: [F.signin], attachmentCount: 1 }),
  thing({ id: "aj-now-3", title: "Fix the spacing tokens flagged in QA", from: "mike", ...L.system, ownerImportance: "now", personalPace: "now", workStatus: "under_progress", dueAt: dayAt(0, 12), dueHasTime: true, createdAt: ago(2, 6), files: [F.board], attachmentCount: 1 }),
  thing({ id: "aj-now-4", title: "Sign off the launch banner artwork", from: "sarah", ...L.brand, ownerImportance: "now", personalPace: "now", acknowledgement: "waiting_for_catch", caughtAt: null, dueAt: dayAt(0, 18), dueHasTime: true, createdAt: ago(0, 3), files: [F.posters], attachmentCount: 1 }),
  // NEXT
  thing({ id: "aj-next-1", title: "Prepare Thursday's design critique", from: "rahul", ...L.redesign, ownerImportance: "next", personalPace: "next", dueAt: dayAt(1, 11), dueHasTime: true, createdAt: ago(4) }),
  thing({ id: "aj-next-2", title: "Design empty states for Buckets", from: "rahul", ...L.redesign, personalPace: "next", workStatus: "under_progress", dueAt: dayAt(2), createdAt: ago(6), files: [F.buckets], attachmentCount: 1 }),
  thing({ id: "aj-next-3", title: "Review the round 3 interview synthesis", from: "sarah", ...L.research, personalPace: "next", dueAt: dayAt(2), createdAt: ago(5), files: [F.notes], attachmentCount: 1 }),
  thing({ id: "aj-next-4", title: "Annotate the contrast issues in the audit", from: "mike", ...L.system, personalPace: "next", dueAt: dayAt(3), createdAt: ago(7) }),
  thing({ id: "aj-next-5", title: "Draft the beta feedback form", from: "neha", ...L.research, personalPace: "next", dueAt: dayAt(4), createdAt: ago(3) }),
  thing({ id: "aj-next-6", title: "Shortlist three logo directions", from: "nithesh", ...L.brand, personalPace: "next", ownerImportance: "now", dueAt: dayAt(5), createdAt: ago(9), files: [F.posters], attachmentCount: 1 }),
  // LATER
  thing({ id: "aj-later-1", title: "Explore a dark mode for Court", from: "rahul", ...L.redesign, ownerImportance: "later", personalPace: "later", dueAt: dayAt(14), createdAt: ago(12) }),
  thing({ id: "aj-later-2", title: "Document the motion principles", from: "mike", ...L.system, ownerImportance: "later", personalPace: "later", dueAt: dayAt(18), createdAt: ago(20) }),
  thing({ id: "aj-later-3", title: "Audit the icon set for duplicates", from: "mike", ...L.system, ownerImportance: "later", personalPace: "later", dueAt: dayAt(21), createdAt: ago(16) }),
  thing({ id: "aj-later-4", title: "Collect competitor onboarding screenshots", from: "sarah", ...L.research, ownerImportance: "later", personalPace: "later", dueAt: dayAt(24), createdAt: ago(14), files: [F.island], attachmentCount: 1 }),
  thing({ id: "aj-later-5", title: "Plan the Q1 design offsite", from: "priya", ownerImportance: "later", personalPace: "later", dueAt: dayAt(35), createdAt: ago(8) }),
  thing({ id: "aj-later-6", title: "Refresh the portfolio case study", from: "arjun", ownerImportance: "later", personalPace: "later", dueAt: dayAt(45), createdAt: ago(30) }),
];

const heldHome: Thing[] = [
  thing({ id: "aj-home-1", title: "Compare the two flats near the lake", from: "neha", ...L.flat, context: "home", ownerImportance: "next", personalPace: "now", workStatus: "under_progress", dueAt: dayAt(0, 20), dueHasTime: true, createdAt: ago(3), files: [F.flatA, F.flatB], attachmentCount: 2 }),
  thing({ id: "aj-home-2", title: "Book movers for the 14th", from: "neha", ...L.flat, context: "home", personalPace: "next", dueAt: dayAt(3), createdAt: ago(4), files: [F.truck], attachmentCount: 1 }),
  thing({ id: "aj-home-3", title: "Renew the gym membership", from: "arjun", context: "home", personalPace: "next", dueAt: dayAt(5), createdAt: ago(10) }),
  thing({ id: "aj-home-4", title: "Pick the curtain fabric samples", from: "neha", ...L.decor, context: "home", ownerImportance: "later", personalPace: "later", dueAt: dayAt(12), createdAt: ago(6), files: [F.decor], attachmentCount: 1 }),
  thing({ id: "aj-home-5", title: "Plan Mom's birthday surprise", from: "neha", context: "home", ownerImportance: "later", personalPace: "later", dueAt: dayAt(20), createdAt: ago(5) }),
];

/** Things Arjun tossed to other people, in each of the "Their court" states. */
const tossedByArjun: Thing[] = [
  thing({ id: "aj-out-1", title: "Send the final copy for the onboarding screens", from: "arjun", assignee: P.sarah, ...L.onboarding, acknowledgement: "waiting_for_catch", caughtAt: null, personalPace: null, ownerImportance: "now", dueAt: dayAt(1), createdAt: ago(0, 5) }),
  thing({ id: "aj-out-2", title: "Export the Android icon sizes", from: "arjun", assignee: P.mike, ...L.system, workStatus: "under_progress", personalPace: "now", ownerImportance: "next", dueAt: dayAt(1), createdAt: ago(2) }),
  thing({ id: "aj-out-3", title: "Share the research session recordings", from: "arjun", assignee: P.neha, ...L.research, personalPace: "now", ownerImportance: "now", dueAt: dayAt(-3), createdAt: ago(8) }),
  thing({ id: "aj-out-4", title: "Confirm the photographer for the brand shoot", from: "arjun", assignee: P.sai, ...L.brand, workStatus: "under_progress", personalPace: "next", dueAt: dayAt(4), createdAt: ago(3) }),
  thing({ id: "aj-out-5", title: "Review the contrast fixes in staging", from: "arjun", assignee: P.rahul, ...L.redesign, workStatus: "under_progress", personalPace: "now", dueAt: dayAt(0, 16), dueHasTime: true, createdAt: ago(1) }),
];

/**
 * Sorted history across the last ~180 days, so the Me screen shows a long
 * streak and months of real output. Tuple: title, creator, days ago, context
 * list (or null), home?
 */
type Done = [string, Who, number, keyof typeof L | null, boolean?];
const DONE: Done[] = [
  // The last nine days, one a day: a live streak.
  ["Handoff the tab-bar specs to Android", "rahul", 0, "redesign"],
  ["Fix the sheet corner radius", "mike", 1, "system"],
  ["Review the referral banner copy", "sarah", 2, "brand"],
  ["Update the avatar sizes in the kit", "mike", 3, "system"],
  ["Reply to the beta feedback on onboarding", "priya", 4, "onboarding"],
  ["Pick the movers' quote", "neha", 5, "flat", true],
  ["Tidy the Figma pages for handoff", "rahul", 6, "redesign"],
  ["Sort the research tags", "sarah", 7, "research"],
  ["Approve the splash screen motion", "priya", 8, "onboarding"],
  // Weeks 2–6
  ["Compare the interview shortlists", "sarah", 12, "research"],
  ["Redraw the notification centre", "rahul", 15, "redesign"],
  ["Ship the new button states", "mike", 18, "system"],
  ["Book the usability lab", "neha", 21, "research"],
  ["Choose the brand accent colour", "nithesh", 24, "brand"],
  ["Visit the second flat", "neha", 27, "flat", true],
  ["Review the pricing page layout", "sarah", 31, "brand"],
  ["Confirm the typography scale", "mike", 36, "system"],
  // Months 2–4
  ["Run the card-sort session", "sarah", 45, "research"],
  ["Finish the Court lane redesign", "rahul", 52, "redesign"],
  ["Review the empty-state illustrations", "priya", 60, "onboarding"],
  ["Draft the design principles page", "nithesh", 68, "brand"],
  ["Pick the sofa fabric", "neha", 74, "decor", true],
  ["Sync the colour tokens with code", "mike", 82, "system"],
  ["Interview two power users", "sarah", 91, "research"],
  ["Wire the first prototype", "rahul", 98, "redesign"],
  ["Review the onboarding drop-off data", "priya", 106, "onboarding"],
  // Months 5–6: the early days of the project
  ["Audit the current app screens", "rahul", 118, "redesign"],
  ["Collect the design debt list", "mike", 130, "system"],
  ["Set up the shared Figma library", "mike", 142, "system"],
  ["Kick off the mobile redesign", "priya", 155, "redesign"],
  ["Write the redesign brief", "priya", 163, "redesign"],
  ["Join the team and set up the tools", "nithesh", 172, null],
];

const sortedHistory: Thing[] = DONE.map(([title, from, d, list, home], i) => {
  const sortedAt = ago(d, 2 + (i % 5), (i * 7) % 60);
  return thing({
    id: `aj-done-${i}`,
    title,
    from,
    ...(list ? L[list] : {}),
    context: home ? "home" : "work",
    workStatus: "sorted",
    personalPace: "now",
    ownerImportance: "next",
    dueAt: sortedAt,
    sortedAt,
    caughtAt: ago(d + 2),
    createdAt: ago(d + 4),
    updatedAt: sortedAt,
  });
});

export const ARJUN_THINGS: Thing[] = [...heldWork, ...heldHome, ...tossedByArjun, ...sortedHistory];

// ── Lists ─────────────────────────────────────────────────────────────────
const member = (who: Who, role: ListRole): ListMember => ({
  actorId: P[who].id,
  role,
  initials: P[who].initials,
  name: P[who].name,
  avatarUrl: P[who].avatarUrl ?? null,
});

type ListSeed = Omit<ListRow, "role" | "ownerLine" | "memberCount" | "thingCount" | "doneCount" | "inProgressCount"> & {
  owner: Who;
};

function list(seed: ListSeed): ListRow {
  const { owner, ...row } = seed;
  return {
    ...row,
    role: "collaborator",
    ownerActorId: P[owner].id,
    ownerLine: `Owned by ${P[owner].name}`,
    memberCount: row.members.length,
    thingCount: 0,
    doneCount: 0,
    inProgressCount: 0,
  };
}

export const ARJUN_LISTS: ListRow[] = [
  list({
    id: "a-redesign", name: "Mobile App Redesign", context: "work", owner: "arjun", color: "bg-violet-500",
    description: "The end-to-end redesign of the mobile app: Court, Buckets, onboarding and the handoff to Android and iOS.",
    coverUrl: IMG("design-variants.jpg"),
    members: [member("arjun", "owner"), member("rahul", "collaborator"), member("mike", "collaborator"), member("neha", "collaborator"), member("priya", "view_only")],
    unread: 4, latestActivity: "Rahul shared the checkout wireframes", updatedAt: "20m ago", updatedAtIso: ago(0, 0, 20),
  }),
  list({
    id: "a-system", name: "Design System 2.0", context: "work", owner: "arjun", color: "bg-sky-500",
    description: "Tokens, components and motion: the shared kit that design and engineering both build from.",
    coverUrl: IMG("design-system-board.jpg"),
    members: [member("arjun", "owner"), member("mike", "collaborator"), member("sarah", "collaborator"), member("sai", "view_only")],
    unread: 1, latestActivity: "Mike flagged the spacing tokens", updatedAt: "1h ago", updatedAtIso: ago(0, 1),
  }),
  list({
    id: "a-research", name: "Customer Research Sprint", context: "work", owner: "sarah", color: "bg-emerald-500",
    description: "Interviews, card sorts and synthesis for the next product bets.",
    coverUrl: IMG("field-notes.jpg"),
    members: [member("sarah", "owner"), member("arjun", "collaborator"), member("neha", "collaborator"), member("rohit", "view_only")],
    unread: 0, latestActivity: "Sarah added the round 3 synthesis", updatedAt: "Yesterday", updatedAtIso: ago(1),
  }),
  list({
    id: "a-onboarding", name: "Onboarding Flow v3", context: "work", owner: "priya", color: "bg-amber-500",
    description: "Try first, then sign in: copy, illustrations and the first-run experience.",
    coverUrl: IMG("design-signin.jpg"),
    members: [member("priya", "owner"), member("arjun", "collaborator"), member("rahul", "collaborator"), member("sudheer", "view_only")],
    unread: 2, latestActivity: "Priya asked for the final illustrations", updatedAt: "3h ago", updatedAtIso: ago(0, 3),
  }),
  list({
    id: "a-brand", name: "Brand Refresh", context: "work", owner: "nithesh", color: "bg-rose-500",
    description: "Logo directions, campaign posters and the launch banner.",
    coverUrl: IMG("campaign-posters.jpg"),
    members: [member("nithesh", "owner"), member("arjun", "collaborator"), member("sarah", "collaborator"), member("sai", "collaborator")],
    unread: 0, latestActivity: "Sarah shared the poster set", updatedAt: "2d ago", updatedAtIso: ago(2),
  }),
  list({
    id: "a-flat", name: "New Flat Hunt", context: "home", owner: "arjun", color: "bg-orange-500",
    description: "Viewings, deposits and the move on the 14th.",
    coverUrl: IMG("apartment-balconies.jpg"),
    members: [member("arjun", "owner"), member("neha", "collaborator")],
    unread: 3, latestActivity: "Neha shared photos of the second flat", updatedAt: "45m ago", updatedAtIso: ago(0, 0, 45),
  }),
  list({
    id: "a-decor", name: "Flat Decor Ideas", context: "home", owner: "arjun", color: "bg-cyan-500",
    description: "Colours, fabrics and furniture references for the new place.",
    coverUrl: IMG("decor-app.jpg"),
    members: [member("arjun", "owner"), member("neha", "collaborator")],
    unread: 0, latestActivity: "Arjun pinned the fabric samples", updatedAt: "4d ago", updatedAtIso: ago(4),
  }),
];

/** Cover images for the Lists that already existed. Applied by id. */
export const EXISTING_LIST_COVERS: Record<string, string> = {
  l1: IMG("platforms.jpg"),
  l2: IMG("design-court.jpg"),
  l3: IMG("design-buckets.jpg"),
  l4: IMG("campaign-posters.jpg"),
  l5: IMG("delivery-truck.jpg"),
  l7: IMG("decor-app.jpg"),
};

// ── Buckets (Arjun's own) ─────────────────────────────────────────────────
const collab = (who: Who) => ({ id: P[who].id, name: P[who].name, initials: P[who].initials, avatarUrl: P[who].avatarUrl ?? null });

export const ARJUN_BUCKETS: BucketCard[] = [
  {
    id: "ab1", name: "Redesign Sprint", description: "Everything on the critical path to the redesign release",
    color: "bg-violet-500", pinned: true, thingCount: 17, listCount: 1, progressCompleted: 11, progressTotal: 17,
    updatedAt: "Updated 20m ago", ownerActorId: "p-arjun", context: "work",
    collaborators: [collab("arjun"), collab("rahul"), collab("mike")],
    previews: [
      { title: "Review Rahul's checkout flow wireframes", kind: "thing", state: "NOW", thingId: "aj-now-1" },
      { title: "Design empty states for Buckets", kind: "thing", state: "Progress", thingId: "aj-next-2" },
      { title: "Mobile App Redesign", kind: "list", listId: "a-redesign" },
    ],
  },
  {
    id: "ab2", name: "Design System", description: "Tokens, components and the motion guide",
    color: "bg-sky-500", pinned: true, thingCount: 12, listCount: 1, progressCompleted: 8, progressTotal: 12,
    updatedAt: "Updated 1h ago", ownerActorId: "p-arjun", context: "work",
    collaborators: [collab("arjun"), collab("mike"), collab("sarah")],
    previews: [
      { title: "Fix the spacing tokens flagged in QA", kind: "thing", state: "NOW", thingId: "aj-now-3" },
      { title: "Annotate the contrast issues in the audit", kind: "thing", state: "NEXT", thingId: "aj-next-4" },
      { title: "Design System 2.0", kind: "list", listId: "a-system" },
    ],
  },
  {
    id: "ab3", name: "Design Reviews", description: "Critiques and sign-offs waiting on me",
    color: "bg-amber-500", pinned: true, thingCount: 9, listCount: 1, progressCompleted: 5, progressTotal: 9,
    updatedAt: "Updated 3h ago", ownerActorId: "p-arjun", context: "work",
    collaborators: [collab("arjun"), collab("priya")],
    previews: [
      { title: "Approve final onboarding illustrations", kind: "thing", state: "NOW", thingId: "aj-now-2" },
      { title: "Prepare Thursday's design critique", kind: "thing", state: "NEXT", thingId: "aj-next-1" },
      { title: "Onboarding Flow v3", kind: "list", listId: "a-onboarding" },
    ],
  },
  {
    id: "ab4", name: "Brand & Campaigns", description: "Logo, posters and launch artwork",
    color: "bg-rose-500", pinned: false, thingCount: 8, listCount: 1, progressCompleted: 4, progressTotal: 8,
    updatedAt: "Updated 2d ago", ownerActorId: "p-arjun", context: "work",
    collaborators: [collab("arjun"), collab("nithesh"), collab("sarah"), collab("sai")],
    previews: [
      { title: "Sign off the launch banner artwork", kind: "thing", state: "NOW", thingId: "aj-now-4" },
      { title: "Shortlist three logo directions", kind: "thing", state: "NEXT", thingId: "aj-next-6" },
      { title: "Brand Refresh", kind: "list", listId: "a-brand" },
    ],
  },
  {
    id: "ab5", name: "Research Library", description: "Interviews, synthesis and competitor teardowns",
    color: "bg-emerald-500", pinned: false, thingCount: 10, listCount: 1, progressCompleted: 7, progressTotal: 10,
    updatedAt: "Updated yesterday", ownerActorId: "p-arjun", context: "work",
    collaborators: [collab("arjun"), collab("sarah"), collab("neha")],
    previews: [
      { title: "Review the round 3 interview synthesis", kind: "thing", state: "NEXT", thingId: "aj-next-3" },
      { title: "Collect competitor onboarding screenshots", kind: "thing", state: "LATER", thingId: "aj-later-4" },
      { title: "Customer Research Sprint", kind: "list", listId: "a-research" },
    ],
  },
  {
    id: "ab6", name: "Learning & Inspiration", description: "Ideas worth coming back to",
    color: "bg-indigo-500", pinned: false, thingCount: 5, listCount: 0, progressCompleted: 1, progressTotal: 5,
    updatedAt: "Updated 1w ago", ownerActorId: "p-arjun", context: "work",
    previews: [
      { title: "Explore a dark mode for Court", kind: "thing", state: "LATER", thingId: "aj-later-1" },
      { title: "Document the motion principles", kind: "thing", state: "LATER", thingId: "aj-later-2" },
    ],
  },
  {
    id: "ab7", name: "New Flat", description: "Viewings, deposit and the move",
    color: "bg-orange-500", pinned: true, thingCount: 9, listCount: 2, progressCompleted: 5, progressTotal: 9,
    updatedAt: "Updated 45m ago", ownerActorId: "p-arjun", context: "home",
    collaborators: [collab("arjun"), collab("neha")],
    previews: [
      { title: "Compare the two flats near the lake", kind: "thing", state: "NOW", thingId: "aj-home-1" },
      { title: "Book movers for the 14th", kind: "thing", state: "NEXT", thingId: "aj-home-2" },
      { title: "New Flat Hunt", kind: "list", listId: "a-flat" },
      { title: "Flat Decor Ideas", kind: "list", listId: "a-decor" },
    ],
  },
  {
    id: "ab8", name: "Life Admin", description: "Renewals, bookings and family plans",
    color: "bg-teal-500", pinned: false, thingCount: 6, listCount: 0, progressCompleted: 4, progressTotal: 6,
    updatedAt: "Updated 3d ago", ownerActorId: "p-arjun", context: "home",
    previews: [
      { title: "Renew the gym membership", kind: "thing", state: "NEXT", thingId: "aj-home-3" },
      { title: "Plan Mom's birthday surprise", kind: "thing", state: "LATER", thingId: "aj-home-5" },
    ],
  },
];

// ── Comments (stored newest first, like the live local store) ─────────────
export type SeedComment = {
  id: string;
  body: string;
  author: string;
  at: string;
  attachments?: ThingFile[];
};

/** Write a thread oldest-first; it is stored newest-first. */
function thread(thingId: string, rows: [Who, string, string, ThingFile[]?][]): SeedComment[] {
  return rows
    .map(([who, at, body, attachments], i) => ({
      id: `seed-c-${thingId}-${i}`,
      body,
      author: P[who].name,
      at,
      ...(attachments ? { attachments } : {}),
    }))
    .reverse();
}

export const SEED_THING_COMMENTS: Record<string, SeedComment[]> = {
  "aj-now-1": thread("aj-now-1", [
    ["rahul", ago(1, 20), "Wireframes are in. The address step is the one I am least sure about.", [F.court]],
    ["arjun", ago(1, 18), "Caught. I will go through them this afternoon."],
    ["rahul", ago(1, 6), "No rush on the empty cart, that screen is still rough."],
    ["arjun", ago(0, 3), "The new stepper reads much better. Two notes on the error copy coming up."],
  ]),
  "aj-now-2": thread("aj-now-2", [
    ["priya", ago(1, 3), "Final set from the illustrator. Can you approve by end of day?", [F.signin]],
    ["arjun", ago(0, 5), "Love the warmth in these. One question on the third frame, checking now."],
    ["priya", ago(0, 4), "Thanks, flag anything and I will chase her."],
  ]),
  "aj-now-3": thread("aj-now-3", [
    ["mike", ago(2, 6), "QA found 11 places where spacing drifts from the 8pt scale.", [F.board]],
    ["arjun", ago(2, 2), "That matches what I saw. I will fix the tokens, not each screen."],
    ["mike", ago(1, 4), "Perfect. I will bump the package once you push."],
    ["arjun", ago(0, 1), "Tokens are updated, just double-checking the card padding."],
  ]),
  "aj-next-2": thread("aj-next-2", [
    ["rahul", ago(5), "Empty Buckets feels cold right now. Can we use Coey here?"],
    ["arjun", ago(4), "Yes, a small hello and one clear action. Sketching two options."],
    ["rahul", ago(3), "Option B please. It keeps the page calm.", [F.buckets]],
  ]),
  "aj-next-3": thread("aj-next-3", [
    ["sarah", ago(5), "Synthesis for round 3 is ready. The pattern around first-run trust is strong.", [F.notes]],
    ["arjun", ago(4), "I will read it before Thursday. Can you add the raw quotes too?"],
    ["sarah", ago(4, 2), "Added at the bottom of the doc."],
  ]),
  "aj-next-6": thread("aj-next-6", [
    ["nithesh", ago(9), "Three directions, please. One bold, one calm, one playful.", [F.posters]],
    ["arjun", ago(7), "Starting with the calm one. It fits the product best."],
  ]),
  "aj-home-1": thread("aj-home-1", [
    ["neha", ago(3), "Flat A has the bigger balcony, Flat B is closer to the metro.", [F.flatA, F.flatB]],
    ["arjun", ago(2), "The balcony wins for me. What is the deposit on A?"],
    ["neha", ago(2, 3), "Two months. The broker says it is negotiable."],
    ["arjun", ago(0, 2), "Let us visit A again on Saturday and decide."],
  ]),
  "aj-home-4": thread("aj-home-4", [
    ["neha", ago(6), "These are the colours I had in mind for the living room.", [F.decor]],
    ["arjun", ago(5), "Sage and warm white, I like it. Fabric swatches next."],
  ]),
  "aj-out-3": thread("aj-out-3", [
    ["arjun", ago(8), "Could you share the session recordings by Friday?"],
    ["neha", ago(7), "Caught it. The upload is slow, I will send them in batches."],
    ["arjun", ago(2), "Gentle nudge, we need them for Thursday's critique."],
  ]),
  "aj-out-5": thread("aj-out-5", [
    ["arjun", ago(1), "Staging has the contrast fixes. Could you check on a real device?"],
    ["rahul", ago(0, 6), "On it. Dark text on the sage card still looks light on my phone."],
  ]),
  "aj-done-0": thread("aj-done-0", [
    ["rahul", ago(1), "Tab-bar specs are in the handoff page."],
    ["arjun", ago(0, 5), "Sorted. Handed over with redlines and the motion notes."],
  ]),
  "aj-done-14": thread("aj-done-14", [
    ["neha", ago(28), "Visited the second flat. Photos attached.", [F.flatB]],
    ["arjun", ago(27), "Thanks! The light looks great. Sorted."],
  ]),
};

/** Existing fixture Thing that Arjun already held: give it a real thread. */
SEED_THING_COMMENTS["t5"] = thread("t5", [
  ["priya", ago(0, 4), "Can you coordinate with QA on the remaining fixes before the review?"],
  ["arjun", ago(0, 3), "Yes, I will collect the open items from QA and share a summary."],
]);

// ── Activity (newest first) ───────────────────────────────────────────────
export type SeedActivity = { id: string; event: string; at: string; detail?: string };

const ACTIVITY_FOR: [string, string[][]][] = [
  ["aj-now-1", [["created", ago(2)], ["caught", ago(1, 20)], ["status_changed", ago(1, 6)], ["commented", ago(0, 3)]]],
  ["aj-now-2", [["created", ago(1, 4)], ["file_added", ago(1, 3)], ["commented", ago(0, 4)]]],
  ["aj-now-3", [["created", ago(2, 6)], ["caught", ago(2, 3)], ["status_changed", ago(1, 4)], ["commented", ago(0, 1)]]],
  ["aj-next-2", [["created", ago(6)], ["caught", ago(5)], ["status_changed", ago(3)], ["file_added", ago(3)]]],
  ["aj-next-3", [["created", ago(5)], ["caught", ago(4)], ["file_added", ago(5)]]],
  ["aj-home-1", [["created", ago(3)], ["caught", ago(2)], ["status_changed", ago(2)], ["file_added", ago(3)]]],
  ["aj-out-3", [["created", ago(8)], ["caught", ago(7)], ["nudged", ago(2)], ["due_changed", ago(4)]]],
];
export const SEED_THING_ACTIVITY: Record<string, SeedActivity[]> = Object.fromEntries(
  ACTIVITY_FOR.map(([id, rows]) => [
    id,
    rows.map(([event, at], i) => ({ id: `seed-a-${id}-${i}`, event, at: at! })).reverse(),
  ]),
);

// ── Meetings (future only; the local store lists every non-cancelled row) ──
export type SeedMeeting = {
  id: string;
  listId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  createdBy: string;
  cancelledAt: null;
};
const meeting = (id: string, listId: string, title: string, start: string, end: string, by: Who): SeedMeeting => ({
  id: `seed-m-${id}`, listId, title, startsAt: start, endsAt: end, createdBy: P[by].id, cancelledAt: null,
});
export const SEED_MEETINGS: SeedMeeting[] = [
  meeting("critique", "a-redesign", "Design critique", dayAt(1, 11), dayAt(1, 11, 45), "arjun"),
  meeting("tokens", "a-system", "Token review with engineering", dayAt(3, 15), dayAt(3, 15, 30), "mike"),
  meeting("onboarding", "a-onboarding", "Onboarding walkthrough", dayAt(2, 16), dayAt(2, 16, 30), "priya"),
  meeting("flat", "a-flat", "Second viewing, Flat A", dayAt(2, 10), dayAt(2, 11), "neha"),
];

// ── List chats: months of conversation, attachments and call history ──────
export type SeedChatMessage = {
  id: string;
  body: string;
  author: string;
  at: string;
  kind?: "message" | "system";
  attachment?: ChatAttachment | null;
};

function chat(listId: string, rows: [Who, string, string, ("call" | ChatAttachment)?][]): SeedChatMessage[] {
  return rows.map(([who, at, body, extra], i) => {
    const isCall = extra === "call";
    return {
      id: `seed-${listId}-${i}`,
      author: P[who].name,
      at,
      body,
      ...(isCall ? { kind: "system" as const } : {}),
      ...(extra && !isCall ? { attachment: extra } : {}),
    };
  });
}

export const ARJUN_LIST_MESSAGES: Record<string, SeedChatMessage[]> = {
  "a-redesign": chat("a-redesign", [
    ["priya", ago(171), "Welcome to the redesign list. Arjun owns design, Rahul owns the build plan."],
    ["arjun", ago(171, 1), "Thanks Priya. First step is an audit of every current screen."],
    ["rahul", ago(150), "Audit done. 62 screens, about a third are near duplicates."],
    ["arjun", ago(149), "Perfect. I will group them into flows tomorrow."],
    ["arjun", ago(120), "started a call", "call"],
    ["neha", ago(120, 0, -20), "Great session. Notes are in the doc."],
    ["rahul", ago(97), "First clickable prototype is wired up.", chatImage("design-variants.jpg", "Home-variants.jpg", 180_000)],
    ["mike", ago(96), "Android can match this. The sheet animation needs a spec."],
    ["arjun", ago(85), "started a call", "call"],
    ["arjun", ago(64), "Court lanes are locked. Moving on to Buckets."],
    ["priya", ago(63), "Love the new Court. Can we try it with real data on Friday?"],
    ["arjun", ago(40), "started the meeting \"Design critique\"", "call"],
    ["rahul", ago(14), "Checkout flow v2 is in the file."],
    ["neha", ago(9), "Beta users keep asking for dark mode. Parking it for later?"],
    ["arjun", ago(9, 1), "Yes, tracking it in Later. First the empty states."],
    ["arjun", ago(3), "started a call", "call"],
    ["mike", ago(2), "Android tab-bar is built. Sending a build to QA."],
    ["rahul", ago(0, 1), "Wireframes for checkout are ready for your review.", chatImage("design-court.jpg", "Court-v2.jpg", 124_000)],
    ["arjun", ago(0, 0, 20), "On it, I will leave notes against each frame."],
  ]),
  "a-system": chat("a-system", [
    ["arjun", ago(160), "Starting the system list. First job is the token audit."],
    ["mike", ago(158), "Code has 14 spacing values, design has 8. Let us unify."],
    ["sarah", ago(140), "Colour palette for marketing is attached.", chatImage("campaign-posters.jpg", "Palette-in-use.jpg", 262_000)],
    ["arjun", ago(138), "Thanks, I will fold the accents into the kit."],
    ["mike", ago(110), "started a call", "call"],
    ["arjun", ago(86), "Button states are shipped. Check the focus ring."],
    ["sai", ago(60), "The icon set feels consistent now."],
    ["arjun", ago(30), "System board for the review.", chatImage("design-system-board.jpg", "System-board.jpg", 202_000)],
    ["mike", ago(12), "Spacing drift is back in two places. I will flag them."],
    ["mike", ago(2, 6), "QA found 11 places off the 8pt scale."],
    ["arjun", ago(0, 1), "Tokens updated. Let me know if anything still looks off."],
  ]),
  "a-research": chat("a-research", [
    ["sarah", ago(130), "Round 1 of interviews begins Monday. Neha is scheduling."],
    ["neha", ago(129), "Six slots are booked. I will send reminders."],
    ["arjun", ago(125), "Joining as note-taker for the first two sessions."],
    ["sarah", ago(118), "started a call", "call"],
    ["sarah", ago(90), "Card sort results.", chatImage("field-notes.jpg", "Card-sort-notes.jpg", 179_000)],
    ["arjun", ago(88), "The trust cluster is bigger than I expected."],
    ["rohit", ago(45), "Field team confirms the same pattern in the villages."],
    ["sarah", ago(5), "Round 3 synthesis is ready for review."],
    ["arjun", ago(4), "Reading it tonight."],
  ]),
  "a-onboarding": chat("a-onboarding", [
    ["priya", ago(110), "Goal: try first, then sign in. Let us design the toss before the phone OTP."],
    ["arjun", ago(108), "I like it. A first win before any form."],
    ["rahul", ago(100), "Build estimate is two sprints."],
    ["arjun", ago(80), "started a call", "call"],
    ["sudheer", ago(70), "Drop-off data from the old flow attached for reference."],
    ["priya", ago(40), "Illustrator brief is out."],
    ["arjun", ago(20), "First-run sketch.", chatImage("design-signin.jpg", "Sign-in-QR.jpg", 142_000)],
    ["priya", ago(1, 3), "Final illustrations are in. Please approve by end of day."],
    ["arjun", ago(0, 4), "On it."],
  ]),
  "a-brand": chat("a-brand", [
    ["nithesh", ago(90), "Time to refresh the brand. Calm, human, a little playful."],
    ["arjun", ago(88), "Started a moodboard. Will share by Friday."],
    ["sarah", ago(60), "Campaign posters for the launch.", chatImage("campaign-posters.jpg", "Campaign-posters.jpg", 262_000)],
    ["sai", ago(30), "Photographer is booked for the shoot."],
    ["nithesh", ago(10), "started a call", "call"],
    ["sarah", ago(2), "Banner artwork is ready for sign-off."],
  ]),
  "a-flat": chat("a-flat", [
    ["neha", ago(45), "Found three flats worth a visit this weekend."],
    ["arjun", ago(44), "Great. Send the locations."],
    ["neha", ago(27), "First viewing done. Too dark.", chatImage("apartment-stone.jpg", "Flat-B-stone-facade.jpg", 18_000)],
    ["arjun", ago(14), "started a call", "call"],
    ["neha", ago(3), "Flat A has the bigger balcony.", chatImage("apartment-balconies.jpg", "Flat-A-balconies.jpg", 113_000)],
    ["arjun", ago(2), "That one. What is the deposit?"],
    ["neha", ago(0, 0, 45), "Two months. Broker says it is negotiable."],
  ]),
  "a-decor": chat("a-decor", [
    ["neha", ago(40), "Started a board for the living room."],
    ["arjun", ago(39), "Sage and warm white. I will pin the references.", chatImage("decor-app.jpg", "Decor-references.jpg", 85_000)],
    ["neha", ago(12), "Curtain fabrics at the store this weekend?"],
    ["arjun", ago(4), "Pinned the fabric samples."],
  ]),
};

// ── Notifications for Arjun (spread over the last weeks; most are read) ───
export type SeedArjunNotification = {
  id: string;
  recipientActorId: string;
  title: string;
  body: string;
  at: string;
  thingId?: string;
  type?: string;
  read?: boolean;
};
const note = (id: string, title: string, body: string, at: string, type: string, thingId?: string, read = true): SeedArjunNotification => ({
  id: `seed-aj-${id}`, recipientActorId: "p-arjun", title, body, at, type, read, ...(thingId ? { thingId } : {}),
});

export const ARJUN_NOTIFICATIONS: SeedArjunNotification[] = [
  note("0", "Your morning brief is ready", "4 Things need you today, 5 are waiting on others.", ago(0, 0, 8), "morning_brief", undefined, false),
  note("1", "Rahul tossed you a Thing", "Review Rahul's checkout flow wireframes", ago(2), "thing_assigned", "aj-now-1", false),
  note("2", "Sarah tossed you a Thing", "Sign off the launch banner artwork", ago(0, 3), "thing_assigned", "aj-now-4", false),
  note("3", "New message in New Flat Hunt", "Neha: Two months. Broker says it is negotiable.", ago(0, 0, 45), "list_message", undefined, false),
  note("4", "Mike nudged you", "Fix the spacing tokens flagged in QA", ago(0, 5), "nudged", "aj-now-3", false),
  note("5", "Priya commented", "Final illustrations are in. Please approve by end of day.", ago(1, 3), "thing_comment", "aj-now-2"),
  note("6", "Neha caught your Thing", "Share the research session recordings", ago(7), "thing_caught", "aj-out-3"),
  note("7", "Mike caught your Thing", "Export the Android icon sizes", ago(2), "thing_caught", "aj-out-2"),
  note("8", "Rahul sorted a Thing", "Handoff the tab-bar specs to Android", ago(0, 4), "thing_sorted", "aj-done-0"),
  note("9", "Meeting starts soon", "Design critique on Mobile App Redesign", ago(40), "meeting_reminder"),
  note("10", "You were added to a List", "Brand Refresh", ago(90), "list_member_added"),
  note("11", "Sarah shared a file", "Round 3 synthesis", ago(5), "thing_comment", "aj-next-3"),
  note("12", "Neha started a call", "Flat Hunt call", ago(14), "list_message"),
  note("13", "Priya started a call", "Onboarding Flow v3", ago(80), "list_message"),
];
