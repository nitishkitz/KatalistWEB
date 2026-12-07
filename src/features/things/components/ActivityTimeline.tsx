import { format, isToday, isYesterday, startOfDay } from "date-fns";
import {
  Ban,
  BellRing,
  CalendarClock,
  CheckCircle2,
  CircleDot,
  Clock,
  FileText,
  Flag,
  Gauge,
  Hand,
  Link2,
  MessageSquare,
  Paperclip,
  Plus,
  Repeat,
  RotateCcw,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type TimelineEvent = { id: string; event: string; at: string };

type EventStyle = { label: string; icon: LucideIcon; tone: string };

const NEUTRAL = "bg-slate-100 text-slate-600";
const VIOLET = "bg-violet-100 text-violet-700";

const EVENT_STYLES: Record<string, EventStyle> = {
  created: { label: "Created", icon: Plus, tone: VIOLET },
  assigned: { label: "Assigned", icon: UserPlus, tone: VIOLET },
  thing_assigned: { label: "Assigned", icon: UserPlus, tone: VIOLET },
  reassigned: { label: "Reassigned", icon: Users, tone: VIOLET },
  caught: { label: "Caught", icon: Hand, tone: "bg-sky-100 text-sky-700" },
  thing_caught: { label: "Caught", icon: Hand, tone: "bg-sky-100 text-sky-700" },
  status_changed: { label: "Status changed", icon: CircleDot, tone: NEUTRAL },
  work_status_changed: { label: "Status changed", icon: CircleDot, tone: NEUTRAL },
  sorted: { label: "Sorted", icon: CheckCircle2, tone: "bg-emerald-100 text-emerald-700" },
  thing_sorted: { label: "Sorted", icon: CheckCircle2, tone: "bg-emerald-100 text-emerald-700" },
  reopened: { label: "Reopened", icon: RotateCcw, tone: "bg-amber-100 text-amber-700" },
  cancelled: { label: "Cancelled", icon: Ban, tone: NEUTRAL },
  nudged: { label: "Nudged", icon: BellRing, tone: "bg-amber-100 text-amber-700" },
  snoozed: { label: "Snoozed", icon: Clock, tone: "bg-sky-100 text-sky-700" },
  due_changed: { label: "Due date changed", icon: CalendarClock, tone: "bg-rose-100 text-rose-700" },
  due_date_changed: { label: "Due date changed", icon: CalendarClock, tone: "bg-rose-100 text-rose-700" },
  importance_changed: { label: "Sender’s priority changed", icon: Flag, tone: NEUTRAL },
  pace_changed: { label: "Pace changed", icon: Gauge, tone: NEUTRAL },
  description_updated: { label: "Description updated", icon: FileText, tone: NEUTRAL },
  file_added: { label: "File added", icon: Paperclip, tone: NEUTRAL },
  attachment_added: { label: "File added", icon: Paperclip, tone: NEUTRAL },
  file_removed: { label: "File removed", icon: Paperclip, tone: NEUTRAL },
  attachment_removed: { label: "File removed", icon: Paperclip, tone: NEUTRAL },
  commented: { label: "Commented", icon: MessageSquare, tone: NEUTRAL },
  thing_comment: { label: "Commented", icon: MessageSquare, tone: NEUTRAL },
  bridge_opened: { label: "Shared outside Katalist", icon: Link2, tone: NEUTRAL },
  recurrence_of: { label: "Repeats an earlier Thing", icon: Repeat, tone: NEUTRAL },
  chain_step_of: { label: "Added as a chain step", icon: Link2, tone: NEUTRAL },
};

export function eventStyle(event: string): EventStyle {
  const known = EVENT_STYLES[event];
  if (known) return known;
  const text = event.replaceAll("_", " ").trim();
  return { label: text.charAt(0).toUpperCase() + text.slice(1), icon: CircleDot, tone: NEUTRAL };
}

const time = (iso: string) => {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? at : 0;
};

/** "Created" is the start of a Thing's story, so on a timestamp tie it sorts as the oldest. */
const tieRank = (event: string) => (event === "created" ? 0 : 1);

/** Newest first, grouped by day. */
export function groupTimeline(events: readonly TimelineEvent[]) {
  const sorted = [...events].sort((a, b) => time(b.at) - time(a.at) || tieRank(b.event) - tieRank(a.event));
  const groups: { key: string; label: string; items: TimelineEvent[] }[] = [];
  for (const ev of sorted) {
    const at = time(ev.at);
    const key = String(startOfDay(at).getTime());
    const label = at === 0 ? "Earlier" : isToday(at) ? "Today" : isYesterday(at) ? "Yesterday" : format(at, "EEE, MMM d");
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(ev);
    else groups.push({ key, label, items: [ev] });
  }
  return groups;
}

export function ActivityTimeline({
  events,
  hasMore,
  olderError,
  loadingOlder,
  onLoadOlder,
  error,
}: {
  events: readonly TimelineEvent[];
  hasMore: boolean;
  olderError: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  error: boolean;
}) {
  const groups = groupTimeline(events);
  return (
    <div className="pt-3">
      {error && events.length === 0 ? (
        <p role="alert" className="text-[12px] text-destructive">Couldn't load activity. Retry by reopening this Thing.</p>
      ) : null}
      {!error && events.length === 0 ? (
        <p className="text-[12px] text-muted-foreground">Movement will appear here.</p>
      ) : null}
      {groups.length > 0 ? (
        <ol aria-label="Activity timeline" className="relative">
          {/* One continuous rail behind every day and event. */}
          <span aria-hidden="true" className="absolute bottom-3 left-[11px] top-3 w-px bg-gradient-to-b from-violet-200 via-slate-200 to-slate-100" />
          {groups.map((group, gi) => (
            <li key={group.key} className={cn(gi > 0 && "mt-3")}>
              <p className="relative flex items-center gap-2.5 pb-1.5 text-[12px] font-semibold text-slate-500">
                <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center">
                  <span className="h-2 w-2 rounded-full bg-white ring-2 ring-slate-300" />
                </span>
                {group.label}
              </p>
              <ol>
                {group.items.map((ev) => {
                  const { label, icon: Icon, tone } = eventStyle(ev.event);
                  const at = time(ev.at);
                  return (
                    <li key={ev.id} className="relative flex items-center gap-2.5 py-1">
                      <span className={cn("relative z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full ring-[3px] ring-white", tone)}>
                        <Icon className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-slate-800">{label}</span>
                      {at ? (
                        <time dateTime={ev.at} title={format(at, "MMM d, yyyy · h:mm a")} className="shrink-0 text-[12px] tabular-nums text-slate-400">
                          {format(at, "h:mm a")}
                        </time>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </li>
          ))}
        </ol>
      ) : null}
      {hasMore || olderError ? (
        <button
          type="button"
          disabled={loadingOlder}
          onClick={onLoadOlder}
          className="mt-3 w-full rounded-lg border border-border px-3 py-1.5 text-[12px] text-primary disabled:opacity-50"
        >
          {loadingOlder ? "Loading older activity…" : olderError ? "Couldn't load older activity. Retry" : "Load older activity"}
        </button>
      ) : null}
    </div>
  );
}
