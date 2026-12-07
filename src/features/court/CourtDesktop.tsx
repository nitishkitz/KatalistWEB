import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CourtRefreshNotice } from "@/features/court/CourtRefreshNotice";
import { invalidatePersonalSurfaces } from "@/features/things/personal-shred";
import {
  ChevronRight,
  Clock,
  FolderPlus,
  GripVertical,
  RotateCw,
  Sparkles,
} from "lucide-react";
import type { Thing } from "@/domain/thing";
import { laneOf, theirStateFor } from "@/domain/thing";
import { CoeyInbox } from "./coey/CoeyInbox";
import type { UseCatchup } from "@/features/catchup/use-catchup";
import type { UseMorningBrief } from "@/features/catchup/use-morning-brief";
import { CatchUpOverlay } from "@/features/catchup/CatchUpOverlay";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "@/components/katalist/PersonAvatar";
import { matchProfile, useProfileDirectory } from "@/features/people/directory";
import { MagicBox } from "./MagicBox";
import { InlineThingDetailWorkspace } from "@/features/things/InlineThingDetailWorkspace";
import { ThingDetailContent } from "@/features/things/ThingDetailContent";
import type { CourtLaneStackHandle } from "./CourtLaneStack";
import { CourtWorkspace } from "./CourtWorkspace";
import { useAppContext } from "@/features/context/use-app-context";
import { toast } from "sonner";
import { useTossFeedback } from "./use-toss-feedback";
import { TossReceipt } from "./TossReceipt";
import { CourtBucketsSidePanel } from "./CourtBucketsSidePanel";
import { CourtWithOthersSidebar } from "./CourtWithOthersSidebar";
import { CourtSidebarPane } from "./CourtSidebarPane";
import { CourtDetailModal } from "./CourtDetailModal";
import type { CourtFocusSelection } from "./court-stack-model";
import type { FocusViewTabId } from "./court-stack-model";
import { KatalistIcon } from "./KatalistIcon";
import { classifyAsyncError } from "@/lib/query-policy";
import { extractErrorMessage } from "@/lib/domain-error";
import { logTelemetryEvent } from "@/lib/telemetry";
import {
  DEFAULT_COURT_FILTERS,
  applyCourtView,
  toggleTheirsFocus,
  type CourtAcknowledgementFilter,
  type CourtDueFilter,
  type CourtFilterState,
  type CourtLaneId,
  type CourtQuickFilter,
  type CourtSort,
  type CourtWorkStatusFilter,
  type TheirsFocus,
} from "./court-view-model";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type CourtDesktopProps = {
  now: Thing[];
  next: Thing[];
  later: Thing[];
  theirs: Thing[];
  completedCount?: number;
  isLoading: boolean;
  error: Error | null;
  /** A background refresh failed while earlier data is still on screen. */
  refreshError?: Error | null;
  refetch: () => unknown;
  myActorId: string | null;
  onSelect: (thing: Thing) => void;
  /** T10/mobile-entry: lifted to the shared `CourtPage` ancestor so there is
   *  structurally exactly one `useCatchup()`/`useMorningBrief()` instance
   *  regardless of which breakpoint branch (this desktop surface, or the
   *  separate mobile lane-list block in `src/routes/index.tsx`) is visually
   *  showing -- see the comment above `useMorningBrief`'s call site in
   *  `CourtPage` for why two independent instances would be unsafe. */
  catchup: UseCatchup;
  morningBrief: UseMorningBrief;
  /** A Thing resolved from a `/?thing=<id>` permalink; opened once in the detail modal, then reported handled. */
  permalinkThing?: Thing | null;
  onPermalinkHandled?: () => void;
};

// Supported quick filter presets: "All", "Due", "Waiting", "In Progress"
const quickFilters: Array<[CourtQuickFilter, string]> = [
  ["all", "All"],
  ["due", "Due"],
  ["progress", "In progress"],
  ["unread_comments", "Unread comments"],
];

const sortLabels: Record<CourtSort, string> = {
  due: "Due soon",
  updated: "Recently updated",
  importance: "Owner importance",
  pace: "My pace",
};

function FilterRadioSection<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<[T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <>
      <DropdownMenuLabel className="px-2 pb-1 pt-2 text-[12px] uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </DropdownMenuLabel>
      <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as T)}>
        {options.map(([id, optionLabel]) => (
          <DropdownMenuRadioItem
            key={id}
            value={id}
            className="text-[12px] focus:ring-2 focus:ring-inset focus:ring-ring"
          >
            {optionLabel}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </>
  );
}

function TheirSummaryCard({
  active,
  icon,
  label,
  description,
  count,
  tone,
  onClick,
}: {
  active: boolean;
  icon: "waiting" | "moving" | "needs_attention";
  label: string;
  description: string;
  count: number;
  tone: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex min-h-[50px] items-center gap-2.5 rounded-xl border bg-white px-3 py-2 text-left  outline-none transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-primary ring-1 ring-primary/40 bg-primary/[0.02]"
          : "border-border/70 hover:border-primary/45 ",
      )}
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
          tone,
        )}
      >
        {icon === "waiting" ? (
          <Clock className="h-4 w-4" />
        ) : icon === "moving" ? (
          <RotateCw className="h-4 w-4" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="text-[12px] font-bold text-foreground">{label}</span>
          <span className="text-[12px] font-bold text-foreground ml-1">{count}</span>
        </div>
        <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
          {description}
        </span>
      </div>
      <ChevronRight
        className={cn(
          "h-3.5 w-3.5 text-muted-foreground/60 transition-transform",
          active && "rotate-90 text-primary",
        )}
      />
    </button>
  );
}

export function CourtDesktop({
  now,
  next,
  later,
  isLoading,
  theirs,
  completedCount,
  error,
  refreshError = null,
  refetch,
  myActorId,
  onSelect,
  catchup,
  morningBrief,
  permalinkThing,
  onPermalinkHandled,
}: CourtDesktopProps) {
  const [filters, setFilters] = useState<CourtFilterState>(DEFAULT_COURT_FILTERS);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<CourtSort>("due");
  const qc = useQueryClient();
  // Catch/pace/sort mutations (swipe gestures, the detail modal's buttons)
  // only refetched Court's own query, so a Thing sorted here stayed stale
  // in Nudges/Lists/Buckets until those screens' own staleTime elapsed or
  // they remounted. invalidatePersonalSurfaces already invalidates
  // ["court"] itself (no need to also call refetch()) — it's the same
  // reconciliation ThingDetailContent's button path already uses on every
  // mutation.
  // `epoch` is the caller's own captured epoch (before its mutation's
  // first await) -- this proxy has no epoch of its own to read; it just
  // forwards whichever caller passes, and invalidatePersonalSurfaces
  // itself is the single enforcement point that checks it.
  const refreshAfterMutation = useCallback((epoch: number) => invalidatePersonalSurfaces(qc, epoch), [qc]);
  const [focusSelection, setFocusSelection] = useState<CourtFocusSelection | null>(null);
  const [modalSelection, setModalSelection] = useState<{ lane: FocusViewTabId; thing: Thing } | null>(null);
  const [theirFocus, setTheirFocus] = useState<TheirsFocus | null>(null);
  const [theirSelectedId, setTheirSelectedId] = useState<string | null>(null);
  const [heroRect, setHeroRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  // F04/T10-mobile-entry: `catchup`/`morningBrief` are received as props from
  // the shared `CourtPage` ancestor rather than called here directly.
  // CourtDesktop's OWN rendered output is CSS-hidden below `lg` (see the
  // wrapping `hidden lg:block` below), but the component itself was always
  // mounted at every breakpoint -- so a second, truly independent mobile
  // entry point calling these hooks itself would have raced this one for
  // the same daily claim (see `use-morning-brief.ts`'s attempt-token
  // system, which owns exactly one attempt per scope but has no
  // cross-instance coordination). Lifting the single call up to `CourtPage`
  // and passing the result down here (and to the mobile branch) keeps
  // "exactly one automatic controller" true structurally, not just by
  // convention.
  const directory = useProfileDirectory();
  const laneRefs = useRef<Partial<Record<CourtLaneId, CourtLaneStackHandle | null>>>({});
  const originRef = useRef<{
    lane: FocusViewTabId;
    thingId: string;
    element: HTMLElement;
    restoreFocus: boolean;
  } | null>(null);
  const savedPositionsRef = useRef<
    Partial<Record<CourtLaneId, { activeIndex: number; activeThingId: string | null }>>
  >({});
  const focusIndexRef = useRef(0);

  const view = useMemo(
    () => applyCourtView({ now, next, later, theirs }, filters, query, sort),
    [now, next, later, theirs, filters, query, sort],
  );
  // T09/E05 fix: MagicBox's "Open" toast action is created at
  // mutation-success time but clicked later, after further renders/
  // refetches -- a callback that closes over `view` directly would keep
  // reading the array snapshot from whichever render defined it. This ref
  // is written on every render (not via useEffect, which would lag one
  // render behind) so the callback below always resolves against the
  // latest `view`, matching the existing viewRef/xRef idiom already used
  // in src/features/catchup/use-morning-brief.ts for the same problem.
  const viewRef = useRef(view);
  viewRef.current = view;

  const { context } = useAppContext();
  const rawCourt = useMemo(
    () => ({ now, next, later, theirs }),
    [now, next, later, theirs],
  );
  const visibleCourt = useMemo(
    () => ({ now: view.now, next: view.next, later: view.later, theirs: view.theirs }),
    [view.now, view.next, view.later, view.theirs],
  );
  const tossFeedback = useTossFeedback({
    userId: myActorId,
    context,
    rawCourt,
    visibleCourt,
    laneRefs,
  });

  // T09/E-04: "nothing to show" used to render the same per-lane "No
  // Things match this view." regardless of WHY -- a genuinely empty Court
  // (nothing tossed yet) and a Court with plenty of Things that a search/
  // filter happens to have narrowed to zero looked identical, with no way
  // to tell which one you were looking at or a single action to recover.
  const rawMyLaneTotal = now.length + next.length + later.length;
  const visibleMyLaneTotal = view.now.length + view.next.length + view.later.length;
  const isCourtGenuinelyEmpty = rawMyLaneTotal === 0;
  const isFilteredToZero = !isCourtGenuinelyEmpty && visibleMyLaneTotal === 0;
  const hasActiveSearchOrFilters =
    Boolean(query.trim()) ||
    Boolean(filters.personId) ||
    filters.due !== "any" ||
    filters.acknowledgement !== "any" ||
    filters.workStatus !== "any" ||
    filters.quick !== DEFAULT_COURT_FILTERS.quick;
  const clearAllFilters = () => {
    setFilters(DEFAULT_COURT_FILTERS);
    setQuery("");
  };

  const collaborators = useMemo(() => {
    const allThings = [...now, ...next, ...later, ...theirs];
    const map = new Map<string, Thing["assignee"]>();
    for (const t of allThings) {
      if (t.assignee && t.assignee.id && !map.has(t.assignee.id)) {
        map.set(t.assignee.id, t.assignee);
      }
      if (t.owner && t.owner.id && !map.has(t.owner.id)) {
        map.set(t.owner.id, t.owner);
      }
      if (t.creator && t.creator.id && !map.has(t.creator.id)) {
        map.set(t.creator.id, t.creator);
      }
    }
    const all = Array.from(map.values());
    const named = all.filter((p) => p.name && p.name.toLowerCase() !== "someone");
    return named.length > 0 ? named : all;
  }, [now, next, later, theirs]);

  const theirGroups = useMemo(
    () => ({
      waiting_for_catch: view.theirs.filter(
        (thing) => theirStateFor(thing) === "waiting_for_catch",
      ),
      moving: view.theirs.filter((thing) => theirStateFor(thing) === "moving"),
      needs_attention: view.theirs.filter((thing) => theirStateFor(thing) === "needs_attention"),
    }),
    [view.theirs],
  );
  const theirSelectedThing = view.theirs.find((thing) => thing.id === theirSelectedId) ?? null;

  const closeFocus = useCallback(() => {
    setHeroRect(null);
    const origin = originRef.current;
    setFocusSelection(null);
    if (!origin?.restoreFocus) return;

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!origin.element.isConnected) return;
        if (origin.element.matches(":focus-visible")) return;
        if (origin.element.tabIndex >= 0) {
          origin.element.focus();
          return;
        }
        if (origin.lane !== "theirs") {
          laneRefs.current[origin.lane]?.focusThing(origin.thingId);
        }
      });
    });
  }, []);

  const handleViewAll = useCallback(
    (lane: FocusViewTabId) => {
      setHeroRect(null);
      const laneThings = lane === "theirs" ? view.theirs : view[lane];
      const activePosition = lane === "theirs" ? undefined : savedPositionsRef.current[lane];
      const activeId = activePosition?.activeThingId ?? laneThings[0]?.id;
      if (activeId) {
        setFocusSelection({ lane, thingId: activeId });
      } else {
        setFocusSelection({ lane, thingId: "" });
      }
    },
    [view],
  );

  const selectedLaneThings = focusSelection
    ? focusSelection.lane === "theirs"
      ? view.theirs
      : view[focusSelection.lane]
    : null;

  useEffect(() => {
    if (!focusSelection || !selectedLaneThings) return;
    const identityIndex = selectedLaneThings.findIndex(
      (thing) => thing.id === focusSelection.thingId,
    );
    if (identityIndex >= 0) {
      focusIndexRef.current = identityIndex;
      return;
    }
    if (selectedLaneThings.length === 0) {
      closeFocus();
      return;
    }

    const nextIndex = Math.max(0, Math.min(focusIndexRef.current, selectedLaneThings.length - 1));
    focusIndexRef.current = nextIndex;
    const nextThingId = selectedLaneThings[nextIndex].id;
    setFocusSelection((current) =>
      current && current.lane === focusSelection.lane
        ? { lane: current.lane, thingId: nextThingId }
        : current,
    );
  }, [closeFocus, focusSelection, selectedLaneThings]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || !focusSelection) return;
      closeFocus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeFocus, focusSelection]);

  const detailedFilterCount =
    Number(filters.due !== "any") +
    Number(filters.acknowledgement !== "any") +
    Number(filters.workStatus !== "any");

  const setDetailedFilter = <K extends keyof CourtFilterState>(
    key: K,
    value: CourtFilterState[K],
  ) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const handleOpen = (lane: FocusViewTabId, thing: Thing, element: HTMLElement) => {
    const savedPositions: Partial<
      Record<CourtLaneId, { activeIndex: number; activeThingId: string | null }>
    > = {};
    for (const laneId of ["now", "next", "later"] as const) {
      const position = laneRefs.current[laneId]?.getPosition();
      if (position) savedPositions[laneId] = position;
    }
    savedPositionsRef.current = savedPositions;
    originRef.current = {
      lane,
      thingId: thing.id,
      element,
      restoreFocus: element?.matches ? element.matches(":focus-visible") : false,
    };
    const list = lane === "theirs" ? view.theirs : view[lane];
    focusIndexRef.current = list.findIndex((candidate) => candidate.id === thing.id);
    const cardEl = element?.closest ? (element.closest("article") ?? element) : element;
    if (cardEl?.getBoundingClientRect) {
      const rect = cardEl.getBoundingClientRect();
      setHeroRect({
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      });
    } else {
      setHeroRect(null);
    }
    setModalSelection({ lane, thing });
  };

  // Open a Thing from the Morning Brief overlay. Closes the overlay (as a
  // real dismissal, same as Escape/X/backdrop -- see F03) and opens the
  // usual detail modal; no hero animation (the origin card lives in the overlay).
  const openCatchUpThing = (thing: Thing) => {
    morningBrief.dismiss();
    logTelemetryEvent({ category: "brief_action", outcome: "success", scope: "morning-brief" });
    setHeroRect(null);
    const lane: FocusViewTabId = thing.assignee.id === myActorId ? laneOf(thing) : "theirs";
    setModalSelection({ lane, thing });
  };

  const handleShowInCourt = useCallback(
    (thingId: string) => {
      const allRaw = [...now, ...next, ...later, ...theirs];
      const target = allRaw.find((t) => t.id === thingId);
      if (!target) {
        toast.error("That Thing was deleted or is no longer accessible.");
        return;
      }

      if (focusSelection) {
        closeFocus();
      }

      const isInTheirs = theirs.some((t) => t.id === thingId);
      if (isInTheirs) {
        const isVisibleInTheirs = view.theirs.some((t) => t.id === thingId);
        if (!isVisibleInTheirs) {
          toast.info(`"${target.title || "Thing"}" is in With Others, hidden by current filters.`, {
            action: {
              label: "Clear filters & show",
              onClick: () => {
                clearAllFilters();
                setTimeout(() => {
                  setWithOthersOpenNarrow(true);
                  setTheirFocus(theirStateFor(target));
                  setTheirSelectedId(target.id);
                }, 50);
              },
            },
          });
          return;
        }

        setWithOthersOpenNarrow(true);
        setTheirFocus(theirStateFor(target));
        setTheirSelectedId(target.id);
        return;
      }

      const lane = now.some((t) => t.id === thingId)
        ? "now"
        : next.some((t) => t.id === thingId)
          ? "next"
          : "later";

      const isVisibleInLane = view[lane].some((t) => t.id === thingId);
      if (!isVisibleInLane) {
        toast.info(`"${target.title || "Thing"}" is hidden by current filters.`, {
          action: {
            label: "Clear filters & show",
            onClick: () => {
              clearAllFilters();
              setTimeout(() => {
                const revealed = laneRefs.current[lane]?.revealThing(thingId, { focus: true });
                if (revealed) {
                  tossFeedback.triggerCardEmphasis(thingId);
                }
              }, 50);
            },
          },
        });
        return;
      }

      const revealed = laneRefs.current[lane]?.revealThing(thingId, { focus: true });
      if (revealed) {
        tossFeedback.triggerCardEmphasis(thingId);
      } else {
        toast.info("Please wait for the current action to finish, then try again.");
      }
    },
    [now, next, later, theirs, view, focusSelection, closeFocus, tossFeedback],
  );

  const handleOpenThingFromFeedback = useCallback(
    (thingId: string) => {
      const allRaw = [...now, ...next, ...later, ...theirs];
      const target = allRaw.find((t) => t.id === thingId);
      if (!target) {
        toast.error("That Thing was deleted or is no longer accessible.");
        return;
      }
      tossFeedback.clearEmphasis(thingId);
      openCatchUpThing(target);
    },
    [now, next, later, theirs, tossFeedback],
  );

  // Open a permalinked Thing once. No hero animation: there is no origin card for a link.
  useEffect(() => {
    if (!permalinkThing) return;
    setHeroRect(null);
    const lane: FocusViewTabId = permalinkThing.assignee.id === myActorId ? laneOf(permalinkThing) : "theirs";
    setModalSelection({ lane, thing: permalinkThing });
    onPermalinkHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permalinkThing?.id]);

  const [showBucketsPanel, setShowBucketsPanel] = useState(false);
  // E01: at 1024-1279px (Tailwind's lg but not yet xl), the lanes grid
  // plus a permanently-visible With Others sidebar leaves each lane too
  // narrow to be readable -- With Others sits behind this named toggle in
  // that range instead. At >=1280px (xl) it's back to always visible,
  // regardless of this state, via the xl:block override on its wrapper.
  const [withOthersOpenNarrow, setWithOthersOpenNarrow] = useState(false);
  const [withOthersOccupiedWidth, setWithOthersOccupiedWidth] = useState(0);

  useEffect(() => {
    const handleDragStart = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("application/katalist-thing") || e.dataTransfer?.types.includes("text/plain")) {
        setShowBucketsPanel(true);
      }
    };

    const handleDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("application/katalist-thing")) {
        setShowBucketsPanel(true);
      }
    };

    const handleDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("application/katalist-thing")) {
        setShowBucketsPanel(true);
      }
    };

    const handleDragEnd = () => {
      setShowBucketsPanel(false);
    };

    const handleDrop = () => {
      setTimeout(() => setShowBucketsPanel(false), 100);
    };

    window.addEventListener("dragstart", handleDragStart);
    window.addEventListener("dragenter", handleDragEnter);
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("dragend", handleDragEnd);
    window.addEventListener("drop", handleDrop);

    return () => {
      window.removeEventListener("dragstart", handleDragStart);
      window.removeEventListener("dragenter", handleDragEnter);
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("dragend", handleDragEnd);
      window.removeEventListener("drop", handleDrop);
    };
  }, []);

  useEffect(() => {
    if (error) console.error("[Court] load failed", error);
  }, [error]);

  if (error) {
    // B-03: an expired/confirmed-unauthenticated session is not a transient
    // load failure -- retrying the same request will just fail again the
    // same way, since it's the identity, not the network, that's the
    // problem. Court has no meaningful "forbidden"/"not-found" case (it is
    // always the viewer's own Things), so unauthenticated is the one
    // access-loss kind worth distinguishing here.
    const errorKind = classifyAsyncError(error);
    const unauthenticated = errorKind === "unauthenticated";
    const errorDetail = errorKind === "timeout"
      ? "The server took longer than 15 seconds to answer."
      : extractErrorMessage(error) ?? null;
    return (
      <div className="hidden lg:block">
        <section className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-border bg-white px-8 text-center">
          <KatalistIcon name="stuck" className="h-7 w-7 text-status-now" />
          <h2 className="mt-3 text-sm font-semibold">
            {unauthenticated ? "Your session has ended." : "The Court could not be loaded."}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {unauthenticated
              ? "Your Things are unchanged. Sign in again to keep going."
              : "Your Things are unchanged. Try loading the Court again."}
          </p>
          {!unauthenticated && errorDetail ? (
            <p className="mt-2 max-w-md break-words text-[12px] text-muted-foreground/80">Details: {errorDetail}</p>
          ) : null}
          {unauthenticated ? (
            <a
              href="/auth"
              className="mt-4 h-10 rounded-lg border border-primary px-4 text-xs font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring inline-flex items-center"
            >
              Sign in
            </a>
          ) : (
            <button
              type="button"
              onClick={() => void refetch()}
              className="mt-4 h-10 rounded-lg border border-primary px-4 text-xs font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </button>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="court-desktop relative hidden lg:block min-h-[calc(100vh-7rem)] w-full min-w-0 px-6 py-3">
      {isLoading ? (
        <p className="mb-2 text-[12px] text-muted-foreground" aria-live="polite">
          Loading your Court…
        </p>
      ) : null}
      {refreshError ? <CourtRefreshNotice onRetry={() => void refetch()} /> : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-3.5 border-r border-border/70 pr-4">
            {quickFilters.map(([id, label]) => {
              const isActive = filters.quick === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setDetailedFilter("quick", id)}
                  className={cn(
                    "inline-flex min-h-8 items-center rounded-full px-3 py-1 text-[13px] transition-colors outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "bg-[#ece7fe] text-[#503188] font-medium"
                      : "text-[#1d1d1d] hover:text-[#503188] font-normal",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {collaborators.length > 0 ? (
            <div className="ml-2 flex items-center gap-1">
              {collaborators.map((person) => {
                const isActive = filters.personId === person.id;
                return (
                  <button
                    key={person.id}
                    type="button"
                    title={isActive ? `Clear filter for ${person.name}` : `Filter by ${person.name}`}
                    aria-label={`Filter by ${person.name}`}
                    aria-pressed={isActive}
                    onClick={() => {
                      setFilters((current) => ({
                        ...current,
                        personId: current.personId === person.id ? null : person.id,
                      }));
                    }}
                    className={cn(
                      "flex h-8 min-h-8 items-center gap-1.5 rounded-full border px-2 py-1 !rounded-full transition-all duration-200 outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-ring",
                      isActive
                        ? "border-primary bg-primary/10 ring-2 ring-primary ring-offset-2 scale-110 "
                        : "border-border/80 hover:border-primary/45 opacity-75 hover:opacity-100 hover:scale-105",
                    )}
                  >
                    <PersonAvatar
                      name={person.name}
                      initials={person.initials}
                      src={person.avatarUrl}
                      size={20}
                    />
                    <span className="text-[12px] font-medium pr-0.5">{person.name.split(' ')[0]}</span>
                    {isActive ? (
                      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-white hidden" />
                    ) : null}
                  </button>
                );
              })}
              {filters.personId ? (
                <button
                  type="button"
                  onClick={() => setFilters((current) => ({ ...current, personId: null }))}
                  className="ml-1 inline-flex h-8 min-h-8 items-center rounded-full bg-primary/10 px-2 text-[12px] font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer"
                  title="Clear person filter"
                >
                  ✕ Clear
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* E01: only rendered in the 1024-1279px band (lg but not xl) --
              at xl and up the sidebar is always visible, so this toggle
              would be redundant there. */}
          <button
            type="button"
            onClick={() => setWithOthersOpenNarrow((open) => !open)}
            aria-pressed={withOthersOpenNarrow}
            className="hidden lg:inline-flex xl:hidden h-8 items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 text-[12px] font-medium text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            With Others
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[12px] text-muted-foreground">
              {theirGroups.waiting_for_catch.length + theirGroups.moving.length + theirGroups.needs_attention.length}
            </span>
          </button>

          <label className="flex h-8 w-48 items-center gap-2 rounded-lg border border-border bg-white px-2.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring">
            <KatalistIcon name="search" className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search Court"
              className="min-h-8 min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted-foreground"
              aria-label="Search Court"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="inline-flex h-8 w-8 items-center justify-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Clear search"
                title="Clear search"
              >
                <KatalistIcon name="clear-input" className="h-3 w-3" />
              </button>
            ) : null}
          </label>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex h-8 min-w-[150px] items-center gap-2 rounded-lg border border-border bg-white px-2.5 text-[12px] outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Sort Court: ${sortLabels[sort]}`}
              >
                <KatalistIcon name="sort" className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Order: {sortLabels[sort]}</span>
                <KatalistIcon
                  name="chevron-down"
                  className="ml-auto h-3 w-3 text-muted-foreground"
                />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 bg-white">
              <DropdownMenuLabel className="text-[12px] text-muted-foreground">
                Sort within each lane
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={sort}
                onValueChange={(value) => setSort(value as CourtSort)}
              >
                {(Object.entries(sortLabels) as Array<[CourtSort, string]>).map(([id, label]) => (
                  <DropdownMenuRadioItem
                    key={id}
                    value={id}
                    className="text-[12px] focus:ring-2 focus:ring-inset focus:ring-ring"
                  >
                    {label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-lg border bg-white px-2.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  detailedFilterCount ? "border-primary text-primary" : "border-border",
                )}
                aria-label={
                  detailedFilterCount
                    ? `Filter Court (${detailedFilterCount} active)`
                    : "Filter Court"
                }
              >
                <KatalistIcon name="filter" className="h-3.5 w-3.5" />
                Filter{detailedFilterCount ? ` (${detailedFilterCount})` : ""}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 bg-white">
              <FilterRadioSection<CourtDueFilter>
                label="Due"
                value={filters.due}
                options={[
                  ["any", "Any due state"],
                  ["overdue", "Past its date"],
                  ["today", "Today"],
                  ["this_week", "This week"],
                  ["no_due", "No due date"],
                ]}
                onChange={(value) => setDetailedFilter("due", value)}
              />
              <DropdownMenuSeparator className="border-t border-border bg-transparent" />
              <FilterRadioSection<CourtAcknowledgementFilter>
                label="Acknowledgement"
                value={filters.acknowledgement}
                options={[
                  ["any", "Any acknowledgement"],
                  ["waiting_for_catch", "Waiting for Catch"],
                  ["caught", "Caught"],
                ]}
                onChange={(value) => setDetailedFilter("acknowledgement", value)}
              />
              <DropdownMenuSeparator className="border-t border-border bg-transparent" />
              <FilterRadioSection<CourtWorkStatusFilter>
                label="Work status"
                value={filters.workStatus}
                options={[
                  ["any", "Any work status"],
                  ["not_started", "Not Started"],
                  ["under_progress", "Under Progress"],
                ]}
                onChange={(value) => setDetailedFilter("workStatus", value)}
              />
              <DropdownMenuItem
                disabled={detailedFilterCount === 0}
                onSelect={() =>
                  setFilters((current) => ({ ...DEFAULT_COURT_FILTERS, quick: current.quick }))
                }
                className="mt-1 border-t border-border pt-2 text-[12px] text-primary focus:ring-2 focus:ring-inset focus:ring-ring"
              >
                Clear detailed filters
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* T09/E-04: distinguishes a genuinely empty Court (nothing tossed
          yet -- Magic Box right below is the capture action) from a Court
          with Things that a search/filter has narrowed to zero (Clear
          filters is the recovery action), and states the visible/total
          count so filtering to zero is never mistaken for "there's
          nothing here". */}
      {!focusSelection && isCourtGenuinelyEmpty ? (
        <div className="mb-3 rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-3 text-center text-[13px] text-muted-foreground">
          Your Court is clear. Toss something below to get started.
        </div>
      ) : null}
      {!focusSelection && isFilteredToZero ? (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 px-4 py-3">
          <p className="text-[13px] text-muted-foreground">
            No Things match your current search/filters ({rawMyLaneTotal} in Court overall).
          </p>
          {hasActiveSearchOrFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="shrink-0 rounded-lg border border-border bg-white px-3 py-1.5 text-[12px] font-medium text-foreground outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : null}

      {!focusSelection ? <CoeyInbox className="mb-3" /> : null}

      <div className="flex w-full min-w-0 items-start gap-4">
        {/* Lanes */}
        <div className="court-lanes-region min-h-0 min-w-0 flex-1 flex flex-col h-[calc(100vh-8rem)]">
          <CourtWorkspace
            selection={focusSelection}
            lanes={{ now: view.now, next: view.next, later: view.later }}
            theirs={view.theirs}
            myActorId={myActorId}
            initialPositions={savedPositionsRef.current}
            laneRefs={laneRefs}
            feedbackByThingId={tossFeedback.feedbackByThingId}
            heroRect={heroRect}
            onOpen={handleOpen}
            onSelectThing={(thingId, lane) =>
              setFocusSelection((current) =>
                current ? { lane: lane ?? current.lane, thingId } : current,
              )
            }
            onClose={closeFocus}
            onRefresh={refreshAfterMutation}
            onViewAll={handleViewAll}
          />
        </div>

        {/* Buckets side panel shown while dragging */}
        {showBucketsPanel && (
          <CourtBucketsSidePanel onClose={() => setShowBucketsPanel(false)} />
        )}

        {/* WITH OTHERS right sidebar — hidden while buckets panel is open.
            Always visible at xl (>=1280px); at lg-only (1024-1279px) it's
            behind the "With Others" toggle above, since three lanes plus
            this sidebar leaves each lane too narrow to be readable there.
            Section groups: "Needs Attention", "Waiting for Catch", "Moving"
            Selected detail renders InlineThingDetailWorkspace with theirSelectedId / setTheirSelectedId(selectedThing.id) */}
        <CourtSidebarPane
          className={cn(withOthersOpenNarrow ? "block" : "hidden", "xl:block", showBucketsPanel && "!hidden")}
          onOccupiedWidthChange={setWithOthersOccupiedWidth}
        >
          <CourtWithOthersSidebar
            theirGroups={theirGroups}
            theirFocus={theirFocus}
            setTheirFocus={setTheirFocus}
            theirs={view.theirs}
            onOpenThing={(thing, origin) => handleOpen("theirs", thing, origin)}
            onViewAllTheirs={() => handleViewAll("theirs")}
            theirSelectedId={theirSelectedId}
            setTheirSelectedId={setTheirSelectedId}
            directory={directory}
          />
        </CourtSidebarPane>
      </div>

      <div aria-live="polite" className="sr-only">
        {tossFeedback.announcement}
      </div>

      {!focusSelection && (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-6"
          // Keep the original centered position until the sidebar reaches it.
          // 720px = the 672px composer plus its two 24px page gutters.
          style={{ right: showBucketsPanel ? 0 : `max(0px, calc(${withOthersOccupiedWidth * 2 + 720}px - 100vw))` }}
        >
          <div className="pointer-events-auto w-full max-w-2xl">
            <TossReceipt
              items={tossFeedback.items}
              collapsed={tossFeedback.collapsed}
              expandedDetails={tossFeedback.expandedDetails}
              onExpandDetails={tossFeedback.setExpandedDetails}
              onShow={handleShowInCourt}
              onOpen={handleOpenThingFromFeedback}
              onDismiss={tossFeedback.dismissReceipt}
              onMouseEnter={() => tossFeedback.setIsHovered(true)}
              onMouseLeave={() => tossFeedback.setIsHovered(false)}
              onFocus={() => tossFeedback.setIsFocused(true)}
              onBlur={() => tossFeedback.setIsFocused(false)}
            />
            <MagicBox
              desktop
              extraPeople={collaborators}
              onCaptureCommitted={tossFeedback.recordCommit}
              onThingCreated={(thingId) => {
                const currentView = viewRef.current;
                const created = [
                  ...currentView.now,
                  ...currentView.next,
                  ...currentView.later,
                  ...currentView.theirs,
                ].find((candidate) => candidate.id === thingId);
                if (created) openCatchUpThing(created);
              }}
            />
          </div>
        </div>
      )}
      {modalSelection && (
        <CourtDetailModal
          thing={modalSelection.thing}
          lane={modalSelection.lane}
          isOpen={Boolean(modalSelection)}
          onClose={() => setModalSelection(null)}
          onOpenFullView={() => {
            const { lane, thing } = modalSelection;
            setModalSelection(null);
            setFocusSelection({ lane, thingId: thing.id });
          }}
          onRefresh={refreshAfterMutation}
        />
      )}

      <CatchUpOverlay
        open={morningBrief.open}
        onClose={morningBrief.dismiss}
        moments={catchup.moments}
        myActorId={myActorId}
        surfaceMoment={catchup.surfaceMoment}
        onOpenThing={openCatchUpThing}
        isLoading={catchup.isLoading}
        error={catchup.error}
        isEmpty={catchup.isEmpty}
        hasFetchedOnce={catchup.hasFetchedOnce}
        onRefresh={() => {
          refetch();
          catchup.refresh();
        }}
      />
    </div>
  );
}
