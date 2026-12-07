/** Conversation proposals are private drafts, never proof that a write happened. */
export type ConversationContext = "work" | "home";
export type DraftField =
  | "title"
  | "description"
  | "assigneeProfileId"
  | "dueDate"
  | "ownerImportance"
  | "selectedAssetIds";
export type ThoughtDraft = {
  id: string;
  userId: string;
  context: ConversationContext;
  revision: number;
  title: string;
  description: string;
  assigneeProfileId: string | null;
  dueDate: string;
  ownerImportance: "now" | "next" | "later";
  selectedAssetIds: string[];
  userEdited: DraftField[];
  status: "editing" | "submitting" | "outcome_unknown" | "created";
  createdThingId: string | null;
  timezone: string;
  completionWarnings?: string[];
};
export function createThought(
  input: Pick<ThoughtDraft, "id" | "userId" | "context" | "title" | "description"> & {
    timezone?: string;
  },
): ThoughtDraft {
  return {
    ...input,
    timezone: input.timezone ?? "UTC",
    revision: 0,
    assigneeProfileId: null,
    dueDate: "",
    ownerImportance: "next",
    selectedAssetIds: [],
    userEdited: [],
    status: "editing",
    createdThingId: null,
  };
}
export type DraftChanges = Partial<Pick<ThoughtDraft, DraftField>>;
export function patchThought(
  draft: ThoughtDraft,
  patch: { baseRevision: number; source: "user" | "assistant"; changes: DraftChanges },
): { draft: ThoughtDraft; conflicts: string[] } {
  if (draft.status !== "editing" || patch.baseRevision !== draft.revision)
    return { draft, conflicts: ["revision"] };
  const changes: DraftChanges = {};
  const conflicts: string[] = [];
  const edited = new Set(draft.userEdited);
  for (const key of Object.keys(patch.changes) as DraftField[]) {
    if (
      ![
        "title",
        "description",
        "assigneeProfileId",
        "dueDate",
        "ownerImportance",
        "selectedAssetIds",
      ].includes(key)
    )
      continue;
    if (patch.source === "assistant" && edited.has(key)) {
      conflicts.push(key);
      continue;
    }
    const value = patch.changes[key];
    if (value === undefined) continue;
    Object.assign(changes, { [key]: value });
    if (patch.source === "user") edited.add(key);
  }
  return {
    draft: Object.keys(changes).length
      ? { ...draft, ...changes, revision: draft.revision + 1, userEdited: [...edited] }
      : draft,
    conflicts,
  };
}
/** This stable key is for the existing server-enforced per-user idempotency receipt. */
export function commitIdentity(draft: ThoughtDraft): string {
  return `thought:${draft.userId}:${draft.id}:${draft.revision}`;
}

export type Evidence = {
  id: string;
  kind: "web_page" | "provider_quote" | "generated" | "user_file";
  url: string;
  retrievedAt: string;
  expiresAt?: string;
  availability: "verified_snapshot" | "schedule_only" | "advertised_from" | "unknown";
};
export function safeEvidenceUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      host.includes(".") &&
      !/^(localhost|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) &&
      !host.endsWith(".local") &&
      !host.includes(":") &&
      !/^\d+(\.\d+){3}$/.test(host)
    );
  } catch {
    return false;
  }
}
export function validateEvidence(value: unknown): value is Evidence {
  if (!value || typeof value !== "object") return false;
  const e = value as Evidence;
  return (
    typeof e.id === "string" &&
    Boolean(e.id) &&
    ["web_page", "provider_quote", "generated", "user_file"].includes(e.kind) &&
    safeEvidenceUrl(e.url) &&
    Number.isFinite(Date.parse(e.retrievedAt)) &&
    ["verified_snapshot", "schedule_only", "advertised_from", "unknown"].includes(e.availability) &&
    (e.kind !== "generated" || e.availability === "unknown") &&
    (!e.expiresAt ||
      (Number.isFinite(Date.parse(e.expiresAt)) &&
        Date.parse(e.expiresAt) > Date.parse(e.retrievedAt)))
  );
}
export type FlightOption = {
  id: string;
  evidenceId: string;
  airline: string;
  departureAt: string;
  arrivalAt: string;
  amountMinor: number;
  currency: string;
  priceBasis: string;
  bookingUrl: string;
};
export function validateFlightOption(
  value: unknown,
  evidence: Evidence[],
  now: number,
): value is FlightOption {
  if (!value || typeof value !== "object") return false;
  const f = value as FlightOption;
  const e = evidence.find((e) => e.id === f.evidenceId);
  return Boolean(
    e &&
    validateEvidence(e) &&
    e.kind === "provider_quote" &&
    e.availability === "verified_snapshot" &&
    e.expiresAt &&
    Date.parse(e.expiresAt) > now &&
    Date.parse(e.retrievedAt) <= now &&
    typeof f.id === "string" &&
    f.id &&
    typeof f.airline === "string" &&
    f.airline &&
    Number.isSafeInteger(f.amountMinor) &&
    f.amountMinor >= 0 &&
    /^[A-Z]{3}$/.test(f.currency) &&
    typeof f.priceBasis === "string" &&
    f.priceBasis.trim() &&
    safeEvidenceUrl(f.bookingUrl) &&
    new URL(f.bookingUrl).origin === new URL(e.url).origin &&
    Number.isFinite(Date.parse(f.departureAt)) &&
    Date.parse(f.departureAt) > now &&
    Date.parse(f.arrivalAt) > Date.parse(f.departureAt),
  );
}
