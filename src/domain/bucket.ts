/** A Bucket as the gallery and pickers show it. Shared by live data, demo data and the UI. */

export type BucketCard = {
  id: string;
  name: string;
  description: string;
  color: string;
  pinned: boolean;
  thingCount: number;
  listCount: number;
  progressCompleted?: number;
  progressTotal?: number;
  updatedAt: string;
  ownerActorId?: string;
  context: "work" | "home";
  thingIds?: string[];
  tags?: string[];
  collaborators?: {
    id: string;
    name: string;
    avatarUrl?: string | null;
    initials: string;
  }[];
  previews: {
    title: string;
    kind: "thing" | "list";
    state?: string;
    thingId?: string;
    listId?: string;
  }[];
};
