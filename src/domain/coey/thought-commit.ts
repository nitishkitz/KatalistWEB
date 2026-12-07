import { zonedInstant } from "./calendar";
import { commitIdentity, type ThoughtDraft } from "./conversation";
export type ThoughtCommitResult = { thingId: string; warnings: string[] };
export type ThoughtCommitDeps = {
  commit: (key: string, item: Record<string, unknown>) => Promise<string>;
  saveDescription: (thingId: string, text: string) => Promise<void>;
  attach: (thingId: string, assetIds: string[]) => Promise<string[]>;
  isCurrent: () => boolean;
};
export class ThoughtValidationError extends Error {}
/** Creation is idempotent. Subsequent enrichment failures never invite another task. */
export async function submitThought(
  draft: ThoughtDraft,
  deps: ThoughtCommitDeps,
): Promise<ThoughtCommitResult> {
  if (!deps.isCurrent())
    throw new ThoughtValidationError("Your session changed. Reopen the thought before tossing.");
  if (!draft.title.trim() || draft.title.length > 500 || draft.description.length > 30000)
    throw new ThoughtValidationError(
      "Enter a title up to 500 characters and a description up to 30,000 characters.",
    );
  if (draft.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(draft.dueDate))
    throw new ThoughtValidationError("Choose a valid due date.");
  if (
    draft.dueDate &&
    new Date(`${draft.dueDate}T12:00:00Z`).toISOString().slice(0, 10) !== draft.dueDate
  )
    throw new ThoughtValidationError("Choose a valid calendar date.");
  const dueAt = draft.dueDate
    ? new Date(zonedInstant(draft.dueDate, 12 * 60, draft.timezone)).toISOString()
    : null;
  const item = {
    title: draft.title.trim(),
    text_raw: draft.title.trim(),
    kind: "task",
    mode: draft.context,
    holder_profile_id: draft.assigneeProfileId,
    lane: draft.ownerImportance,
    rule_id: "conversation-review",
    ...(draft.dueDate ? { due_at: dueAt, due_has_time: false } : {}),
    inputs: { conversation_draft_id: draft.id, conversation_draft_revision: draft.revision },
  };
  const thingId = await deps.commit(commitIdentity(draft), item);
  if (!thingId)
    throw new Error(
      "The creation result could not be confirmed. Retry without changing the draft.",
    );
  const warnings: string[] = [];
  if (!deps.isCurrent())
    return { thingId, warnings: ["Your session changed; open the Thing to check its details."] };
  if (draft.description.trim()) {
    try {
      await deps.saveDescription(thingId, draft.description);
    } catch {
      warnings.push("Description could not be confirmed.");
    }
  }
  if (draft.selectedAssetIds.length && deps.isCurrent()) {
    try {
      warnings.push(...(await deps.attach(thingId, draft.selectedAssetIds)));
    } catch {
      warnings.push("Selected attachments could not be confirmed.");
    }
  }
  return { thingId, warnings };
}
