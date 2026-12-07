import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import { useSessionDraft } from "@/features/drafts/use-session-draft";
import { authedFetch } from "@/lib/authed-fetch";
import { getIdentityEpoch, isEpochCurrent } from "@/features/realtime/identity-cache-policy";
import { conversationHistory, type ConversationMessage } from "@/domain/coey/conversation-history";
import type { ThoughtDraft } from "@/domain/coey/conversation";

const EMPTY_MESSAGES: ConversationMessage[] = [];
type ArchivedDiscussion = {
  id: string;
  label: string;
  history: ConversationMessage[];
  thought: ThoughtDraft | null;
  revision: number;
};
const EMPTY_ARCHIVES: ArchivedDiscussion[] = [];

/** Durable sync is opt-in only after migration + retention/deletion readiness. No local plaintext transcript storage. */
export function useConversationSession(scopeKey: string, context: "work" | "home") {
  const qc = useQueryClient();
  const { user } = useSession();
  const messages = useSessionDraft<ConversationMessage[]>(
    "coey-conversation",
    scopeKey,
    EMPTY_MESSAGES,
  );
  const archives = useSessionDraft<ArchivedDiscussion[]>("coey-archives", scopeKey, EMPTY_ARCHIVES);
  const thought = useSessionDraft<ThoughtDraft | null>("coey-thought", scopeKey, null);
  const [status, setStatus] = useState("Kept for this signed-in session; refreshing may clear it.");
  const [enabled, setEnabled] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const conversationId = useRef<string | null>(null);
  const serverRevision = useRef(0);
  const lastSaved = useRef("");
  const [saving, setSaving] = useState(false);
  const lastAttempt = useRef("");
  const saveController = useRef<AbortController | null>(null);
  const loadEpoch = useRef(0);
  useEffect(() => {
    const abort = new AbortController(),
      epoch = getIdentityEpoch(qc).epoch;
    const current = () => !abort.signal.aborted && isEpochCurrent(qc, epoch);
    loadEpoch.current = epoch;
    const initialMessages = messages.revision,
      initialThought = thought.revision;
    void (async () => {
      try {
        const r = await authedFetch("/api/coey/capabilities", { signal: abort.signal });
        if (!r.ok) return;
        const data = await r.json();
        if (!current() || !data.capabilities?.durableHistory?.enabled) return;
        const key = `katalist:coey-conversation-id:${scopeKey}`;
        let id: string | null = null;
        try {
          id = localStorage.getItem(key);
        } catch {
          /* no persistence claim when unavailable */
        }
        if (!id || !/^[\da-f-]{36}$/i.test(id)) {
          id = crypto.randomUUID();
          try {
            localStorage.setItem(key, id);
          } catch {
            /* session only recovery */
          }
        }
        conversationId.current = id;
        const response = await authedFetch(`/api/coey/conversation?id=${id}&context=${context}`, {
          signal: abort.signal,
        });
        if (!current()) return;
        if (response.status === 404) {
          setEnabled(true);
          setLoaded(true);
          return;
        }
        if (!response.ok)
          throw new Error("Saved discussion could not be loaded; it has not been overwritten.");
        const saved = (await response.json()) as {
          revision: number;
          state: { messages?: unknown; thought?: ThoughtDraft | null };
        };
        if (!Number.isInteger(saved.revision))
          throw new Error("Saved discussion has an invalid version.");
        serverRevision.current = saved.revision;
        // Never replace local typing or a local draft while the read was in flight.
        const { getDraftRevision } = await import("@/features/drafts/session-drafts");
        if (
          getDraftRevision(qc, "coey-conversation", scopeKey) !== initialMessages ||
          getDraftRevision(qc, "coey-thought", scopeKey) !== initialThought
        )
          throw new Error("A saved discussion exists. Reload before replacing your current edits.");
        messages.write(conversationHistory(saved.state.messages));
        const d = saved.state.thought;
        if (
          d &&
          d.userId === user?.id &&
          d.context === context &&
          typeof d.title === "string" &&
          typeof d.description === "string" &&
          Array.isArray(d.selectedAssetIds) &&
          Array.isArray(d.userEdited) &&
          Number.isInteger(d.revision)
        )
          thought.write({ ...d, status: d.status === "submitting" ? "outcome_unknown" : d.status });
        setEnabled(true);
        setLoaded(true);
        setStatus("Saved privately · retained for 30 days after activity.");
      } catch (e) {
        if (current())
          setStatus(
            e instanceof Error ? e.message : "Discussion is available for this session only.",
          );
      }
    })();
    return () => {
      abort.abort();
      saveController.current?.abort();
    };
    // This session is remounted at an identity/scope boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, context, user?.id, qc]);
  useEffect(() => {
    if (!enabled || !loaded || !conversationId.current || saving) return;
    const state = { messages: messages.value.slice(-100), thought: thought.value };
    const snapshot = JSON.stringify(state);
    if (snapshot === lastSaved.current || snapshot === lastAttempt.current) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      lastAttempt.current = snapshot;
      saveController.current = abort;
      setSaving(true);
      setStatus("Saving discussion…");
      void (async () => {
        try {
          const r = await authedFetch("/api/coey/conversation", {
            method: "POST",
            signal: abort.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: conversationId.current,
              context,
              revision: serverRevision.current,
              state,
            }),
          });
          if (!r.ok)
            throw new Error(
              r.status === 409
                ? "Discussion changed elsewhere. Your current edits are still here; reload before saving."
                : "The save could not be confirmed. Current edits remain in this session.",
            );
          const receipt = await r.json();
          if (!abort.signal.aborted && isEpochCurrent(qc, loadEpoch.current)) {
            serverRevision.current = receipt.revision;
            lastSaved.current = snapshot;
            setStatus("Saved privately · retained for 30 days after activity.");
          }
        } catch (e) {
          if (!abort.signal.aborted && isEpochCurrent(qc, loadEpoch.current))
            setStatus(e instanceof Error ? e.message : "Not saved.");
        } finally {
          if (!abort.signal.aborted) setSaving(false);
        }
      })();
    }, 600);
    return () => clearTimeout(timer);
  }, [enabled, loaded, messages.value, thought.value, context, qc, saving]);
  const archiveCurrent = () => {
    if (messages.value.length || thought.value)
      archives.write(
        [
          ...archives.value.filter((a) => a.id !== conversationId.current),
          {
            id: conversationId.current ?? crypto.randomUUID(),
            label:
              messages.value.find((t) => t.role === "user")?.content.slice(0, 70) ??
              "Thought draft",
            history: messages.value,
            thought: thought.value,
            revision: serverRevision.current,
          },
        ].slice(-20),
      );
  };
  const clear = async () => {
    if (thought.value?.status === "submitting" || thought.value?.status === "outcome_unknown")
      throw new Error(
        "Resume the draft and confirm the previous Toss before starting another discussion.",
      );
    if (saving) throw new Error("Wait for the current save before starting another discussion.");
    archiveCurrent();
    messages.clear();
    thought.clear();
    serverRevision.current = 0;
    lastSaved.current = "";
    lastAttempt.current = "";
    conversationId.current = crypto.randomUUID();
    try {
      localStorage.setItem(`katalist:coey-conversation-id:${scopeKey}`, conversationId.current);
    } catch {
      /* metadata only */
    }
  };
  const restore = (id: string) => {
    if (
      saving ||
      thought.value?.status === "submitting" ||
      thought.value?.status === "outcome_unknown"
    )
      return false;
    const item = archives.value.find((a) => a.id === id);
    if (!item) return false;
    archiveCurrent();
    messages.write(item.history);
    if (item.thought) thought.write(item.thought);
    else thought.clear();
    conversationId.current = item.id;
    serverRevision.current = item.revision;
    lastSaved.current = "";
    lastAttempt.current = "";
    try {
      localStorage.setItem(`katalist:coey-conversation-id:${scopeKey}`, item.id);
    } catch {
      /* metadata only */
    }
    return true;
  };

  return {
    history: messages.value,
    setHistory: messages.write,
    status,
    clear,
    restore,
    archives: archives.value,
    thought: thought.value,
  };
}
