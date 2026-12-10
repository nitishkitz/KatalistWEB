import { useQuery } from "@tanstack/react-query";
import { CheckSquare, Folder, ListChecks, Square } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import type { ChatPlaceRef } from "./use-list-messages";

/**
 * Read-only views for the richer chat messages the mobile app sends (10 Dec 2026 findings 10,
 * 12 and 17): code blocks, checklists, voice notes and #Bucket / #List references. The web shows
 * them faithfully; creating them is mobile-only for now.
 */

export function ChatCodeBlock({ code, language, mine }: { code: string; language?: string; mine: boolean }) {
  return (
    <div className={cn("overflow-hidden rounded-[12px] border", mine ? "border-[#5a36b8] bg-[#1d1530]" : "border-[#ebecf7] bg-[#16121f]")}>
      <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-[#b9aed0]">
        <span>{language || "Code"}</span>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 hover:bg-white/10"
          onClick={() => void navigator.clipboard?.writeText(code)}
        >
          Copy
        </button>
      </div>
      <pre className="max-h-72 overflow-auto px-3 pb-3 font-mono text-[12px] leading-[18px] text-[#efeaf8]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

type ChecklistItemRow = { id: string; body: string; position: number; done_at: string | null };

export function ChatChecklistCard({ checklistId, title }: { checklistId: string; title: string }) {
  const { data: items } = useQuery({
    queryKey: ["list-checklist-items", checklistId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("list_checklist_items" as never)
        .select("id, body, position, done_at")
        .eq("checklist_id", checklistId)
        .order("position", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as ChecklistItemRow[];
    },
    staleTime: 15_000,
  });
  const done = items?.filter((i) => i.done_at).length ?? 0;
  const total = items?.length ?? 0;
  return (
    <div className="w-[280px] rounded-[14px] border border-[#ebecf7] bg-white p-3">
      <div className="flex items-center gap-2">
        <ListChecks className="h-4 w-4 text-[#6638ec]" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[#281d35]">{title}</span>
        {items ? <span className="text-[11px] text-[#757b9e]">{done}/{total}</span> : null}
      </div>
      {total > 0 ? (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#f0ecf6]">
          <div className="h-full rounded-full bg-[#6638ec]" style={{ width: `${Math.round((done / total) * 100)}%` }} />
        </div>
      ) : null}
      <ul className="mt-2 grid gap-1.5">
        {(items ?? []).map((item) => (
          <li key={item.id} className="flex items-start gap-2 text-[12.5px] text-[#281d35]">
            {item.done_at ? (
              <CheckSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6638ec]" aria-label="Done" />
            ) : (
              <Square className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a3a7c2]" aria-label="Not done" />
            )}
            <span className={cn(item.done_at && "text-[#757b9e] line-through")}>{item.body}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-[#8487a7]">Tick items in the Katalist app.</p>
    </div>
  );
}

export function ChatAudioClip({ url, name }: { url?: string; name: string }) {
  if (!url) return <span className="text-[12px] text-[#8487a7]">Voice note unavailable</span>;
  return <audio controls preload="none" src={url} aria-label={name} className="mt-1.5 h-9 w-[260px]" />;
}

export function ChatPlaceRefs({ refs }: { refs: ChatPlaceRef[] }) {
  if (!refs.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {refs.map((ref) =>
        ref.type === "list" ? (
          <Link
            key={`${ref.type}-${ref.id}`}
            to="/lists/$listId"
            params={{ listId: ref.id }}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f0f7] px-2.5 py-1 text-[12px] font-medium text-[#281d35] hover:bg-[#ebe4f5]"
          >
            <ListChecks className="h-3.5 w-3.5 text-[#4f46e5]" aria-hidden="true" />
            {ref.name}
          </Link>
        ) : (
          <span
            key={`${ref.type}-${ref.id}`}
            title="Buckets are private to their owner"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f0f7] px-2.5 py-1 text-[12px] font-medium text-[#281d35]"
          >
            <Folder className="h-3.5 w-3.5 text-[#db2777]" aria-hidden="true" />
            {ref.name}
          </span>
        ),
      )}
    </div>
  );
}
