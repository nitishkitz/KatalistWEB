import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { formatDistanceToNowStrict } from "date-fns";
import { ArrowUpRight } from "lucide-react";

import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { PersonAvatar } from "@/components/katalist/PersonAvatar";
import type { Thing } from "@/domain/thing";
import type { BucketCard } from "@/features/buckets/fixtures";
import type { ListRow } from "@/features/lists/fixtures";
import { cn } from "@/lib/utils";
import type { CourtLaneId } from "./court-view-model";
import { KatalistIcon } from "./KatalistIcon";

/**
 * Data the Court card chips need for their hover previews. Provided once by
 * CourtWorkspace from queries it already runs (Lists, Buckets, the Court's own
 * lanes), so hovering a chip never starts a network request.
 */
export type CourtPreviewData = {
  listsById: ReadonlyMap<string, ListRow>;
  bucketsByThingId: ReadonlyMap<string, readonly BucketCard[]>;
  /** The viewer's own Court Things, with the lane each one sits in. */
  courtThings: ReadonlyArray<{ thing: Thing; lane: CourtLaneId }>;
};

const CourtPreviewContext = createContext<CourtPreviewData | null>(null);
export const CourtPreviewProvider = CourtPreviewContext.Provider;
export function useCourtPreviewData() {
  return useContext(CourtPreviewContext);
}

const OPEN_DELAY_MS = 350;
const CLOSE_DELAY_MS = 160;

const laneDot: Record<CourtLaneId, string> = {
  now: "bg-red-500",
  next: "bg-blue-500",
  later: "bg-violet-500",
};
const laneLabel: Record<CourtLaneId, string> = { now: "Now", next: "Next", later: "Later" };
const laneChip: Record<CourtLaneId, string> = {
  now: "bg-red-50 text-red-600",
  next: "bg-blue-50 text-blue-600",
  later: "bg-violet-50 text-violet-600",
};

/**
 * Set inline: the popover's shared elevation utility also sets box-shadow and
 * can out-rank an arbitrary Tailwind shadow class, which left the card flat
 * against the Court surface.
 */
const PREVIEW_SHADOW =
  "0 24px 48px -16px rgba(80, 49, 136, 0.34), 0 8px 18px -8px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(151, 94, 226, 0.08)";

/** Soft violet wash that lifts the identity header off the white body. */
const HEADER_WASH = "bg-gradient-to-b from-violet-50 via-violet-50/50 to-white";

/**
 * The preview card is portalled, but React still bubbles its events through
 * the card tree. Stopping them here keeps a click or drag inside the preview
 * from opening the Thing or starting a lane swipe underneath it.
 */
const stop = (event: SyntheticEvent) => event.stopPropagation();

function relative(iso?: string | null): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  return formatDistanceToNowStrict(at, { addSuffix: true });
}

/** Hover (or keyboard focus) on `children` shows `content` after a short delay. */
export function HoverPreview({ content, label, children }: { content: ReactNode; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);
  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const openSoon = () => {
    clear();
    timer.current = window.setTimeout(() => setOpen(true), OPEN_DELAY_MS);
  };
  const closeSoon = () => {
    clear();
    timer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  };
  useEffect(() => clear, []);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span
          aria-label={label}
          onPointerEnter={(e) => e.pointerType === "mouse" && openSoon()}
          onPointerLeave={(e) => e.pointerType === "mouse" && closeSoon()}
          onPointerDown={() => { clear(); setOpen(false); }}
          className="inline-flex min-w-0 max-w-full"
        >
          {children}
        </span>
      </PopoverAnchor>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={6}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onPointerEnter={clear}
        onPointerLeave={closeSoon}
        onPointerDown={stop}
        onClick={stop}
        onDragStart={stop}
        style={{ boxShadow: PREVIEW_SHADOW }}
        className="w-[320px] overflow-hidden rounded-[16px] border border-violet-200/60 bg-white p-0"
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}

const LIST_AVATAR_COLORS = ["bg-violet-600", "bg-sky-500", "bg-amber-500", "bg-emerald-600", "bg-rose-500", "bg-indigo-600", "bg-teal-500"];

function listAvatarColor(name: string, color?: string | null) {
  if (color?.startsWith("bg-")) return color;
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return LIST_AVATAR_COLORS[Math.abs(hash) % LIST_AVATAR_COLORS.length]!;
}

/**
 * The List's profile picture, as the Lists page shows it: the uploaded cover
 * when there is one, otherwise a coloured circle with the first letter. A cover
 * whose signed URL has expired or fails to load falls back to the letter too.
 */
export function ListAvatar({
  name,
  coverUrl,
  color,
  className,
}: {
  name: string;
  coverUrl?: string | null;
  color?: string | null;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(coverUrl) && failedUrl !== coverUrl;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white",
        !showImage && listAvatarColor(name, color),
        className,
      )}
    >
      {showImage ? (
        <img src={coverUrl!} alt="" className="h-full w-full object-cover" onError={() => setFailedUrl(coverUrl!)} />
      ) : (
        name.trim().slice(0, 1).toUpperCase() || "L"
      )}
    </span>
  );
}

function Progress({ done, total, tone }: { done: number; total: number; tone: string }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between text-[12px] text-slate-500">
        <span>{done} of {total} sorted</span>
        <span className="font-semibold text-slate-800">{pct}%</span>
      </div>
      <div
        role="progressbar"
        aria-label="Sorted"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200/70 shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)]"
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-500", tone)}
          style={{ width: `${pct}%`, minWidth: pct > 0 ? 8 : 0 }}
        />
      </div>
    </div>
  );
}

const statTone = {
  open: { tile: "bg-blue-50 ring-blue-100", value: "text-blue-700", label: "text-blue-700/70" },
  progress: { tile: "bg-amber-50 ring-amber-100", value: "text-amber-700", label: "text-amber-700/70" },
  unread: { tile: "bg-violet-50 ring-violet-100", value: "text-violet-700", label: "text-violet-700/70" },
} as const;

function Stat({ value, label, tone }: { value: number; label: string; tone: keyof typeof statTone }) {
  const t = statTone[tone];
  return (
    <div className={cn("flex-1 rounded-[10px] px-2 py-2 text-center ring-1 ring-inset", t.tile)}>
      <div className={cn("text-[17px] font-semibold leading-none tabular-nums", t.value)}>{value}</div>
      <div className={cn("mt-1.5 text-[12px] font-medium leading-none", t.label)}>{label}</div>
    </div>
  );
}

function AvatarStack({ people }: { people: ReadonlyArray<{ name: string; initials: string; avatarUrl?: string | null }> }) {
  if (people.length === 0) return null;
  const shown = people.slice(0, 4);
  return (
    <div className="flex items-center">
      {shown.map((p, i) => (
        <span key={`${p.name}-${i}`} className={cn("rounded-full ring-2 ring-white", i > 0 && "-ml-1.5")}>
          <PersonAvatar name={p.name} initials={p.initials} src={p.avatarUrl ?? null} size={20} />
        </span>
      ))}
      {people.length > shown.length ? (
        <span className="-ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-100 px-1 text-[12px] font-semibold text-slate-600 ring-2 ring-white">
          +{people.length - shown.length}
        </span>
      ) : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3">
      <p className="text-[12px] font-semibold text-violet-700">{title}</p>
      <div className="mt-2 space-y-1.5">{children}</div>
    </div>
  );
}

function OpenButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center justify-center gap-1 border-t border-violet-100 bg-violet-50/80 py-3 text-[12.5px] font-semibold text-violet-700 transition-colors hover:bg-violet-100 hover:text-violet-800 outline-none focus-visible:bg-violet-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-400"
    >
      {label}
      <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-px group-hover:translate-x-px" aria-hidden="true" />
    </button>
  );
}

export function ListPreviewCard({ list, fallbackName, listId }: { list?: ListRow; fallbackName: string; listId: string }) {
  const navigate = useNavigate();
  const data = useCourtPreviewData();
  const yours = (data?.courtThings ?? []).filter(({ thing }) => thing.listId === listId).slice(0, 3);
  const updated = relative(list?.updatedAtIso ?? null) ?? list?.updatedAt ?? null;
  const open = Math.max(0, (list?.thingCount ?? 0) - (list?.doneCount ?? 0));

  return (
    <div>
      <div className={cn("flex items-start gap-3 px-4 pb-3 pt-4", HEADER_WASH)}>
        <ListAvatar
          name={list?.name ?? fallbackName}
          coverUrl={list?.coverUrl}
          color={list?.color}
          className="h-12 w-12 text-[18px] ring-2 ring-white"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-[#000128]">{list?.name ?? fallbackName}</p>
          <p className="mt-0.5 truncate text-[12px] text-slate-500">
            List{list ? ` · ${list.memberCount} ${list.memberCount === 1 ? "member" : "members"}` : ""}
            {updated ? ` · ${updated}` : ""}
          </p>
        </div>
        {list ? <AvatarStack people={list.members.map((m) => ({ name: m.name, initials: m.initials, avatarUrl: m.avatarUrl }))} /> : null}
      </div>
      {list?.description ? <p className="line-clamp-2 px-4 pb-1 text-[12px] leading-[1.5] text-slate-600">{list.description}</p> : null}
      {list ? (
        <div className="px-4 pb-4">
          <Progress done={list.doneCount} total={list.thingCount} tone="bg-gradient-to-r from-violet-500 to-violet-400" />
          <div className="mt-3 flex gap-2">
            <Stat value={open} label="Open" tone="open" />
            <Stat value={list.inProgressCount} label="In progress" tone="progress" />
            <Stat value={list.unread} label="Unread" tone="unread" />
          </div>
        </div>
      ) : (
        <p className="px-4 pb-3 pt-2 text-[12px] text-slate-500">List details are still loading.</p>
      )}
      {list?.latestActivity ? (
        <Section title="Latest">
          <p className="line-clamp-2 rounded-[10px] border border-slate-200/80 bg-white px-2.5 py-2 text-[12px] leading-[1.45] text-slate-700">{list.latestActivity}</p>
        </Section>
      ) : null}
      {yours.length > 0 ? (
        <Section title="On your Court">
          {yours.map(({ thing, lane }) => (
            <div key={thing.id} className="flex items-center gap-2 rounded-[10px] border border-slate-200/80 bg-white px-2.5 py-1.5 text-[12px]">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", laneDot[lane])} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{thing.title}</span>
              <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold", laneChip[lane])}>{laneLabel[lane]}</span>
            </div>
          ))}
        </Section>
      ) : null}
      <OpenButton label="Open list" onClick={() => void navigate({ to: "/lists/$listId", params: { listId } })} />
    </div>
  );
}

const bucketStateLabel = (state?: string) => {
  if (!state) return null;
  const text = state.replaceAll("_", " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function BucketPreviewCard({ bucket }: { bucket: BucketCard }) {
  const navigate = useNavigate();
  const total = bucket.progressTotal ?? bucket.thingCount;
  const done = bucket.progressCompleted ?? 0;
  const updated = relative(bucket.updatedAt) ?? null;
  const items = bucket.previews.slice(0, 3);

  return (
    <div>
      <div className={cn("flex items-start gap-3 px-4 pb-3 pt-4", HEADER_WASH)}>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-white text-violet-600 ring-1 ring-violet-200/70">
          <KatalistIcon name="hash-bucket" className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-[#000128]">{bucket.name}</p>
          <p className="mt-0.5 truncate text-[12px] text-slate-500">
            Bucket · {bucket.thingCount} {bucket.thingCount === 1 ? "Thing" : "Things"}
            {bucket.listCount > 0 ? ` · ${bucket.listCount} ${bucket.listCount === 1 ? "List" : "Lists"}` : ""}
            {updated ? ` · ${updated}` : ""}
          </p>
        </div>
        <AvatarStack people={bucket.collaborators ?? []} />
      </div>
      {bucket.description ? <p className="line-clamp-2 px-4 pb-1 text-[12px] leading-[1.5] text-slate-600">{bucket.description}</p> : null}
      <div className="px-4 pb-4">{total > 0 ? <Progress done={done} total={total} tone="bg-gradient-to-r from-emerald-500 to-emerald-400" /> : null}</div>
      {items.length > 0 ? (
        <Section title="Inside">
          {items.map((item, i) => (
            <div key={`${item.thingId ?? item.listId ?? item.title}-${i}`} className="flex items-center gap-2 rounded-[10px] border border-slate-200/80 bg-white px-2.5 py-1.5 text-[12px]">
              <KatalistIcon name={item.kind === "list" ? "list" : "hash-bucket"} className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{item.title}</span>
              {bucketStateLabel(item.state) ? (
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-slate-500">{bucketStateLabel(item.state)}</span>
              ) : null}
            </div>
          ))}
        </Section>
      ) : null}
      <OpenButton label="Open bucket" onClick={() => void navigate({ to: "/buckets/$bucketId", params: { bucketId: bucket.id } })} />
    </div>
  );
}
