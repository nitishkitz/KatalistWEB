import { useMemo, type MutableRefObject } from "react";

import type { Thing } from "@/domain/thing";
import { useBuckets } from "@/features/buckets/use-buckets";
import { useLists } from "@/features/lists/use-lists";
import { getBucketRefs } from "@/features/things/local-state";
import { useLocalVersion } from "@/features/things/use-local-version";
import { CourtFocusView } from "./CourtFocusView";
import { CourtPreviewProvider, type CourtPreviewData } from "./CourtChipPreview";
import type { BucketCard } from "@/features/buckets/fixtures";
import { CourtLaneStack, type CourtLaneStackHandle } from "./CourtLaneStack";
import type { CourtFocusSelection, FocusViewTabId } from "./court-stack-model";
import type { CourtLaneId } from "./court-view-model";
import type { CardFeedbackState } from "./toss-feedback-model";

type CourtWorkspaceProps = {
  selection: CourtFocusSelection | null;
  lanes: Record<CourtLaneId, Thing[]>;
  theirs?: Thing[];
  myActorId: string | null;
  initialPositions: Partial<Record<CourtLaneId, { activeIndex: number; activeThingId: string | null }>>;
  laneRefs: MutableRefObject<Partial<Record<CourtLaneId, CourtLaneStackHandle | null>>>;
  feedbackByThingId?: Record<string, CardFeedbackState>;
  onOpen: (lane: FocusViewTabId, thing: Thing, origin: HTMLElement) => void;
  onSelectThing: (thingId: string, lane?: FocusViewTabId) => void;
  onClose: () => void;
  onRefresh: (epoch: number) => unknown;
  onViewAll?: (lane: FocusViewTabId) => void;
  heroRect?: { top: number; left: number; width: number; height: number } | null;
};

export function CourtWorkspace({
  selection,
  lanes,
  theirs,
  myActorId,
  initialPositions,
  laneRefs,
  feedbackByThingId,
  heroRect,
  onOpen,
  onSelectThing,
  onClose,
  onRefresh,
  onViewAll,
}: CourtWorkspaceProps) {
  const { lists } = useLists();
  const { buckets } = useBuckets();
  const localVersion = useLocalVersion();
  const listCoversById = useMemo(
    () => new Map(lists.map((list) => [list.id, list.coverUrl ?? null] as const)),
    [lists],
  );
  // thingId → buckets (membership from fetch + optimistic local refs)
  const bucketCardsByThingId = useMemo(() => {
    void localVersion;
    const map = new Map<string, BucketCard[]>();
    for (const bucket of buckets) {
      const thingIds = new Set<string>();
      for (const id of bucket.thingIds ?? []) thingIds.add(id);
      for (const preview of bucket.previews ?? []) {
        if (preview.kind === "thing" && preview.thingId) thingIds.add(preview.thingId);
      }
      for (const ref of getBucketRefs(bucket.id)) {
        if (ref.thingId) thingIds.add(ref.thingId);
      }
      for (const thingId of thingIds) {
        const placed = map.get(thingId) ?? [];
        if (!placed.some((b) => b.id === bucket.id)) placed.push(bucket);
        map.set(thingId, placed);
      }
    }
    return map;
  }, [buckets, localVersion]);
  const bucketsByThingId = useMemo(
    () => new Map([...bucketCardsByThingId].map(([thingId, placed]) => [thingId, placed.map((b) => b.name)] as const)),
    [bucketCardsByThingId],
  );
  const previewData = useMemo<CourtPreviewData>(
    () => ({
      listsById: new Map(lists.map((list) => [list.id, list] as const)),
      bucketsByThingId: bucketCardsByThingId,
      courtThings: (["now", "next", "later"] as const).flatMap((lane) => lanes[lane].map((thing) => ({ thing, lane }))),
    }),
    [lists, bucketCardsByThingId, lanes],
  );

  if (selection) {
    return (
      <CourtFocusView
        selection={selection}
        lanes={lanes}
        theirs={theirs}
        onSelectThing={onSelectThing}
        onOpen={onOpen}
        onClose={onClose}
        heroRect={heroRect}
      />
    );
  }

  return (
    <CourtPreviewProvider value={previewData}>
    <div className="grid min-h-0 w-full min-w-0 flex-1 grid-cols-3 grid-rows-1 items-stretch gap-3">
      {(["now", "next", "later"] as const).map((lane) => (
        <CourtLaneStack
          key={lane}
          ref={(handle) => {
            laneRefs.current[lane] = handle;
          }}
          lane={lane}
          things={lanes[lane]}
          courtThings={lanes}
          listCoversById={listCoversById}
          bucketsByThingId={bucketsByThingId}
          feedbackByThingId={feedbackByThingId}
          myActorId={myActorId}
          initialPosition={initialPositions[lane]}
          onOpen={(thing, origin) => onOpen(lane, thing, origin)}
          onRefresh={onRefresh}
          onViewAll={onViewAll}
        />
      ))}
    </div>
    </CourtPreviewProvider>
  );
}
