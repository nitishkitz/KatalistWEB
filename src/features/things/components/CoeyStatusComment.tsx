import { format } from "date-fns";
import { Ban, Check, CornerDownRight } from "lucide-react";
import coeyAvatar from "@/assets/coey-catchup.png";
import { cn } from "@/lib/utils";
import type { CoeyMood, CoeyStatusSummary } from "../coey-status-summary";

type Tone = {
  surface: string;
  bar: string;
  ring: string;
  badge: string;
  dot: string;
  next: string;
  /** Urgent states get a live, pulsing dot so the intensity reads at a glance. */
  pulse?: boolean;
};

const URGENT: Tone = {
  surface: "border-rose-200 bg-gradient-to-r from-rose-50 via-white to-white",
  bar: "bg-rose-500",
  ring: "ring-rose-200",
  badge: "bg-rose-100 text-rose-700",
  dot: "bg-rose-500",
  next: "text-rose-700",
  pulse: true,
};
const WARNING: Tone = {
  surface: "border-amber-200 bg-gradient-to-r from-amber-50 via-white to-white",
  bar: "bg-amber-400",
  ring: "ring-amber-200",
  badge: "bg-amber-100 text-amber-800",
  dot: "bg-amber-500",
  next: "text-amber-800",
  pulse: true,
};
const ACTIVE: Tone = {
  surface: "border-violet-200 bg-gradient-to-r from-violet-50 via-white to-white",
  bar: "bg-violet-500",
  ring: "ring-violet-200",
  badge: "bg-violet-100 text-violet-700",
  dot: "bg-violet-500",
  next: "text-violet-700",
};
const PAUSED: Tone = {
  surface: "border-sky-200 bg-gradient-to-r from-sky-50 via-white to-white",
  bar: "bg-sky-400",
  ring: "ring-sky-200",
  badge: "bg-sky-100 text-sky-700",
  dot: "bg-sky-500",
  next: "text-sky-700",
};
const CALM: Tone = {
  surface: "border-slate-200 bg-gradient-to-r from-slate-50 via-white to-white",
  bar: "bg-slate-300",
  ring: "ring-slate-200",
  badge: "bg-slate-100 text-slate-700",
  dot: "bg-slate-400",
  next: "text-violet-700",
};

const TONES: Record<Exclude<CoeyMood, "sorted" | "cancelled">, Tone> = {
  overdue: URGENT,
  blocked: URGENT,
  due_soon: WARNING,
  waiting_for_catch: WARNING,
  in_progress: ACTIVE,
  not_started: CALM,
  snoozed: PAUSED,
  with_sender: PAUSED,
};

/** "now", "10m ago", "3h ago", "2d ago", then the date: short enough for one line. */
function shortAgo(iso: string | undefined, now = Date.now()): string | null {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return null;
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days}d ago` : format(at, "MMM d");
}

function Avatar({ ring, size = "h-5 w-5" }: { ring: string; size?: string }) {
  return (
    <span className={cn("shrink-0 overflow-hidden rounded-full bg-white ring-[1.5px]", ring, size)}>
      <img src={coeyAvatar} alt="" aria-hidden="true" className="h-full w-full object-cover" />
    </span>
  );
}

/** Sorted or cancelled: one calm line, no status prose. */
function TerminalStatus({ summary, updated }: { summary: CoeyStatusSummary; updated: string | null }) {
  const sorted = summary.mood === "sorted";
  return (
    <section
      aria-label="Coey status summary"
      data-mood={summary.mood}
      className={cn(
        "flex items-center gap-2 rounded-lg border px-2.5 py-1.5",
        sorted ? "border-emerald-200 bg-gradient-to-r from-emerald-50 to-white" : "border-slate-200 bg-slate-50/70",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid h-5 w-5 shrink-0 place-items-center rounded-full text-white animate-in zoom-in-50 fade-in duration-500",
          sorted ? "bg-emerald-500 shadow-[0_2px_8px_-1px_rgba(16,185,129,0.6)]" : "bg-slate-400",
        )}
      >
        {sorted ? <Check className="h-3 w-3" strokeWidth={3.2} /> : <Ban className="h-3 w-3" strokeWidth={2.6} />}
      </span>
      <div role="status" aria-live="polite" aria-atomic="true" className="min-w-0 flex-1">
        <p className={cn("truncate text-[13px] font-semibold", sorted ? "text-emerald-900" : "text-slate-700")}>
          {summary.quip ?? summary.current}
        </p>
      </div>
      <span className={cn("shrink-0 text-[12px]", sorted ? "text-emerald-700/70" : "text-slate-400")}>
        Coey{updated ? <> · <time dateTime={summary.updatedAt}>{updated}</time></> : null}
      </span>
    </section>
  );
}

/**
 * Pinned at the top of a Thing's comments: Coey's read of where the Thing
 * stands right now and what should happen next. It is derived on the client
 * from the Thing, its comments and its activity (see coey-status-summary.ts),
 * so it is never stored as a comment and never counts as one.
 *
 * Two lines only: Coey, the status pill, the quip and the time; then the next
 * step. The plain status sentence repeats the pill, so it is kept for screen
 * readers and the hover tooltip rather than shown. The colour follows the
 * Thing's urgency: rose when overdue or blocked, amber when due soon or
 * waiting for a catch, violet while in progress.
 */
export function CoeyStatusComment({ summary }: { summary: CoeyStatusSummary }) {
  const updated = shortAgo(summary.updatedAt);
  if (summary.mood === "sorted" || summary.mood === "cancelled") {
    return <TerminalStatus summary={summary} updated={updated} />;
  }
  const tone = summary.mood ? TONES[summary.mood] : ACTIVE;
  return (
    <section
      aria-label="Coey status summary"
      data-mood={summary.mood}
      title={summary.current}
      className={cn("relative overflow-hidden rounded-lg border py-1.5 pl-3 pr-2.5", tone.surface)}
    >
      <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 w-[3px]", tone.bar)} />
      <div role="status" aria-live="polite" aria-atomic="true" className="min-w-0">
        <div className="flex min-w-0 items-center gap-1.5">
          <Avatar ring={tone.ring} />
          <span className="shrink-0 text-[12.5px] font-semibold text-slate-900">Coey</span>
          {summary.badge ? (
            <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[12px] font-semibold leading-none", tone.badge)}>
              <span aria-hidden="true" className="relative flex h-1.5 w-1.5">
                {tone.pulse ? (
                  <span className={cn("absolute inline-flex h-full w-full rounded-full opacity-70 motion-safe:animate-ping", tone.dot)} />
                ) : null}
                <span className={cn("relative inline-flex h-1.5 w-1.5 rounded-full", tone.dot)} />
              </span>
              {summary.badge}
            </span>
          ) : null}
          <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900">
            {summary.quip ?? summary.current}
          </p>
          {updated ? (
            <time dateTime={summary.updatedAt} title="Last update" className="shrink-0 text-[12px] text-slate-400">
              {updated}
            </time>
          ) : null}
        </div>
        {summary.quip ? <p className="sr-only">{summary.current}</p> : null}
        <p className={cn("mt-0.5 flex items-center gap-1 pl-[26px] text-[12px] font-medium", tone.next)}>
          <CornerDownRight className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate" title={summary.next}>{summary.next}</span>
        </p>
      </div>
    </section>
  );
}
