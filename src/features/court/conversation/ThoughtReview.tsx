import type { ThoughtProposal } from "../../../../server/lib/coey/prepare-thought";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Send, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import { useSessionDraft } from "@/features/drafts/use-session-draft";
import { useAssignablePeople } from "@/features/people/use-assignable";
import { getIdentityEpoch, isEpochCurrent } from "@/features/realtime/identity-cache-policy";
import {
  createThought,
  patchThought,
  type DraftChanges,
  type ThoughtDraft,
} from "@/domain/coey/conversation";
import {
  submitThought,
  ThoughtValidationError,
  type ThoughtCommitResult,
} from "@/domain/coey/thought-commit";
import { CoeyCommitError, commitCoeyItems } from "../coey/commit";
import { saveThingDescription } from "@/features/things/description/save-description";
import { isPreviewMode } from "@/lib/session-mode";
import type { ThingFile } from "@/domain/thing";

export function ThoughtReview({
  scopeKey,
  context,
  listId,
  bucketId,
  proposal,
  initialTitle,
  initialDescription,
  files = [],
  onAttach,
  onBack,
  onOpenThing,
}: {
  scopeKey: string;
  context: "work" | "home";
  listId?: string;
  bucketId?: string;
  proposal?: ThoughtProposal;
  initialTitle: string;
  initialDescription: string;
  files?: ThingFile[];
  onAttach?: (thingId: string, ids: string[]) => Promise<string[]>;
  onBack: () => void;
  onOpenThing: (id: string) => void;
}) {
  const { user } = useSession();
  const qc = useQueryClient();
  const people = useAssignablePeople(listId);
  const saved = useSessionDraft<ThoughtDraft | null>("coey-thought", scopeKey, null);
  const initial = useRef({
    ...createThought({
      id: crypto.randomUUID(),
      userId: user?.id ?? "",
      context,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      title: initialTitle.slice(0, 500),
      description: initialDescription.slice(0, 30000),
    }),
    ...(proposal?.assigneeProfileId ? { assigneeProfileId: proposal.assigneeProfileId } : {}),
    ...(proposal?.dueDate ? { dueDate: proposal.dueDate } : {}),
    ...(proposal?.ownerImportance ? { ownerImportance: proposal.ownerImportance } : {}),
  });
  const draft = saved.value ?? initial.current;
  const { value: savedValue, write: writeSaved } = saved;
  useEffect(() => {
    if (!savedValue) writeSaved(initial.current);
  }, [savedValue, writeSaved]);
  const [result, setResult] = useState<ThoughtCommitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissedProposal, setDismissedProposal] = useState("");
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  // Times the outcome could not be confirmed (a draft restored in that state counts once).
  // After a failed "Check / retry" the user may abandon the draft, so it never traps them.
  const [unconfirmed, setUnconfirmed] = useState(() => (saved.value?.status === "outcome_unknown" ? 1 : 0));
  const inFlight = useRef(false);
  const submitting = pending || draft.status === "submitting";
  const locked = submitting || draft.status === "outcome_unknown" || Boolean(draft.createdThingId);
  const update = (changes: DraftChanges) =>
    saved.write(
      patchThought(draft, { baseRevision: draft.revision, source: "user", changes }).draft,
    );
  const toss = async () => {
    if (inFlight.current || draft.status === "submitting" || !user || draft.createdThingId) return;
    const epoch = getIdentityEpoch(qc).epoch;
    const current = () => isEpochCurrent(qc, epoch);
    inFlight.current = true;
    setPending(true);
    setError(null);
    const snapshot = { ...draft };
    saved.write({ ...draft, status: "submitting" });
    try {
      if (isPreviewMode()) throw new Error("Task creation is disabled in this design preview.");
      const outcome = await submitThought(snapshot, {
        isCurrent: current,
        commit: async (key, item) => {
          const receipt = await commitCoeyItems(key, [{ ...item, list_id: listId ?? null }]);
          return receipt.things[0]?.thing_id ?? "";
        },
        saveDescription: async (id, text) => {
          await saveThingDescription(
            id,
            {
              type: "doc",
              content: text
                .split("\n")
                .map((line) => ({
                  type: "paragraph",
                  content: line ? [{ type: "text", text: line }] : [],
                })),
            },
            0,
          );
        },
        attach: async (id, ids) =>
          onAttach
            ? onAttach(id, ids)
            : ["Selected files are unavailable. Open the Thing to attach them."],
      });
      if (!current()) return;
      if (bucketId) {
        try {
          const { rpcAddToBucket } = await import("@/features/things/rpc");
          await rpcAddToBucket(bucketId, outcome.thingId);
        } catch {
          outcome.warnings.push("The Thing was created, but its Bucket could not be confirmed.");
        }
      }
      if (!current()) return;
      saved.write({
        ...snapshot,
        status: "created",
        createdThingId: outcome.thingId,
        completionWarnings: outcome.warnings,
      });
      setResult(outcome);
      void qc.invalidateQueries({ queryKey: ["court"] });
      void qc.invalidateQueries({ queryKey: ["things"] });
    } catch (e) {
      if (!current()) return;
      const rejected =
        isPreviewMode() || e instanceof ThoughtValidationError || (e instanceof CoeyCommitError && e.rejected);
      saved.write({ ...snapshot, status: rejected ? "editing" : "outcome_unknown" });
      if (!rejected) setUnconfirmed((n) => n + 1);
      setError(e instanceof Error ? e.message : "The result could not be confirmed.");
    } finally {
      inFlight.current = false;
      if (current()) setPending(false);
    }
  };
  const suggested: DraftChanges = proposal
    ? {
        title: proposal.title,
        description: proposal.description,
        ...(proposal.assigneeProfileId ? { assigneeProfileId: proposal.assigneeProfileId } : {}),
        ...(proposal.dueDate ? { dueDate: proposal.dueDate } : {}),
        ...(proposal.ownerImportance ? { ownerImportance: proposal.ownerImportance } : {}),
      }
    : {};
  const proposalKey = JSON.stringify(suggested);
  const hasUpdate = Boolean(
    saved.value &&
    proposalKey !== dismissedProposal &&
    Object.entries(suggested).some(([key, value]) => draft[key as keyof ThoughtDraft] !== value),
  );
  const missingFiles = draft.selectedAssetIds.filter((id) => !files.some((f) => f.id === id));
  const selected = people.find((p) => p.profileId === draft.assigneeProfileId);
  return (
    <section className="coey-thought-review" aria-label="Review thought">
      <div className="flex items-center justify-between gap-3">
        <button type="button" className="coey-text-action" onClick={onBack}>
          <ArrowLeft size={14} /> Back to conversation
        </button>
        <span className="text-xs text-slate-500">Draft</span>
      </div>
      <h3 className="mt-3 text-base font-semibold">Review your thought</h3>
      {!locked && hasUpdate && (
        <div className="mt-2 border-b border-slate-100 pb-2 text-xs text-slate-600">
          <p>Suggested update from the latest discussion:</p>
          <p className="mt-1 font-medium">{proposal?.title}</p>
          <p className="whitespace-pre-wrap">{proposal?.description}</p>
          {proposal?.dueDate && <p>Due: {proposal.dueDate}</p>}
          {proposal?.assigneeProfileId && (
            <p>
              Assign to:{" "}
              {people.find((p) => p.profileId === proposal.assigneeProfileId)?.name ??
                "Resolve assignee before Toss"}
            </p>
          )}
          <button
            className="coey-text-action"
            type="button"
            onClick={() => {
              const updated = patchThought(draft, {
                baseRevision: draft.revision,
                source: "assistant",
                changes: suggested,
              });
              saved.write(updated.draft);
              setConflicts(updated.conflicts);
              setDismissedProposal(proposalKey);
            }}
          >
            Apply suggested changes
          </button>
          <button
            className="coey-text-action ml-3"
            type="button"
            onClick={() => setDismissedProposal(proposalKey)}
          >
            Keep current draft
          </button>
        </div>
      )}
      {!locked && conflicts.length > 0 && (
        <div className="mt-2 text-xs text-amber-800">
          Your manual edits were kept: {conflicts.join(", ")}.
          <button
            className="coey-text-action ml-2"
            type="button"
            onClick={() => {
              update(
                Object.fromEntries(
                  conflicts
                    .filter((k) => k in suggested)
                    .map((k) => [k, suggested[k as keyof DraftChanges]]),
                ) as DraftChanges,
              );
              setConflicts([]);
            }}
          >
            Replace these fields with the suggestion
          </button>
        </div>
      )}
      {!locked && missingFiles.length > 0 && (
        <p role="alert" className="mt-2 text-xs text-amber-800">
          Some selected files are no longer attached. Reattach them or{" "}
          <button
            type="button"
            className="coey-text-action"
            onClick={() =>
              update({
                selectedAssetIds: draft.selectedAssetIds.filter((id) => !missingFiles.includes(id)),
              })
            }
          >
            remove missing files from this thought
          </button>
          .
        </p>
      )}
      <fieldset disabled={locked} className="mt-3 space-y-3 disabled:opacity-75">
        <label className="coey-field">
          Title
          <input
            value={draft.title}
            maxLength={500}
            onChange={(e) => update({ title: e.target.value })}
          />
        </label>
        <label className="coey-field">
          Description
          <textarea
            value={draft.description}
            maxLength={30000}
            rows={4}
            onChange={(e) => update({ description: e.target.value })}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="coey-field">
            Assign to
            <select
              value={draft.assigneeProfileId ?? ""}
              onChange={(e) => update({ assigneeProfileId: e.target.value || null })}
            >
              <option value="">Me</option>
              {people
                .filter((p) => p.profileId && p.profileId !== user?.id)
                .map((p) => (
                  <option key={p.profileId} value={p.profileId}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="coey-field">
            Due date · optional
            <input
              type="date"
              value={draft.dueDate}
              onChange={(e) => update({ dueDate: e.target.value })}
            />
          </label>
        </div>
        <div>
          <span className="text-xs text-slate-600">Shared pace</span>
          <div role="group" aria-label="Thought pace" className="mt-1 flex gap-2">
            {(["now", "next", "later"] as const).map((p) => (
              <button
                type="button"
                data-pace={p}
                aria-pressed={draft.ownerImportance === p}
                className="coey-pace"
                key={p}
                onClick={() => update({ ownerImportance: p })}
              >
                {p[0].toUpperCase() + p.slice(1)}
              </button>
            ))}
          </div>
        </div>
        {files.length > 0 && (
          <div>
            <p className="text-xs text-slate-600">
              Include attachments · {draft.selectedAssetIds.length} selected
            </p>
            {files.map((file) => (
              <label key={file.id} className="mt-1 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={draft.selectedAssetIds.includes(file.id)}
                  onChange={(e) =>
                    update({
                      selectedAssetIds: e.target.checked
                        ? [...draft.selectedAssetIds, file.id]
                        : draft.selectedAssetIds.filter((id) => id !== file.id),
                    })
                  }
                />
                {file.name}
              </label>
            ))}
            <p className="mt-1 text-xs text-slate-500">
              Only files explicitly read in the discussion inform answers. Selected originals will
              be attached.
            </p>
          </div>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
          {draft.status === "outcome_unknown" &&
            " Retry this same draft to check or complete the original Toss; it uses the same submission key."}
        </p>
      )}
      {draft.createdThingId ? (
        <div className="mt-3 space-y-2" role="status">
          <p className="text-sm font-medium">
            Tossed. {selected ? `Assigned to ${selected.name}.` : ""}
          </p>
          {(result?.warnings ?? draft.completionWarnings ?? []).map((w) => (
            <p className="text-sm text-amber-800" key={w}>
              {w} Open the Thing to check; do not toss again.
            </p>
          ))}
          <button
            className="coey-text-action"
            type="button"
            onClick={() => onOpenThing(draft.createdThingId!)}
          >
            Open Thing →
          </button>
          <button
            type="button"
            className="coey-text-action ml-3"
            onClick={() => {
              saved.clear();
              onBack();
            }}
          >
            Done
          </button>
        </div>
      ) : (
        <div className="mt-4 flex items-center justify-between gap-3">
          <button type="button" className="coey-text-action" onClick={onBack}>
            Keep discussing
          </button>
          <button
            type="button"
            disabled={
              submitting ||
              !draft.title.trim() ||
              !user ||
              (draft.status === "editing" && missingFiles.length > 0)
            }
            className="coey-toss"
            onClick={() => void toss()}
          >
            <Send size={14} />
            {submitting
              ? "Tossing…"
              : draft.status === "outcome_unknown"
                ? "Check / retry Toss"
                : selected
                  ? `Toss to ${selected.name}`
                  : "Toss"}
          </button>
        </div>
      )}
      <p className="mt-2 text-[11px] text-slate-500">
        Only this draft and selected files are shared. Your discussion stays private.
      </p>
      {!locked && (
        <button
          type="button"
          className="coey-text-action mt-2"
          onClick={() => {
            saved.clear();
            onBack();
          }}
        >
          <X size={12} /> Discard draft
        </button>
      )}
      {draft.status === "outcome_unknown" && !submitting && unconfirmed >= 2 && (
        <div className="mt-2">
          <p className="text-xs text-amber-800">
            Katalist still cannot confirm this Toss. It may already exist, so check your Court before tossing it again.
          </p>
          <button
            type="button"
            className="coey-text-action mt-1"
            onClick={() => {
              saved.clear();
              onBack();
            }}
          >
            <X size={12} /> Discard draft anyway
          </button>
        </div>
      )}
    </section>
  );
}
