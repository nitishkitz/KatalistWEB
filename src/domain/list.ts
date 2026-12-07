/** List rows and members as the app shows them. Shared by live data, demo data and the UI. */

export type ListRole = "owner" | "collaborator" | "view_only";

export type ListContext = "work" | "home";

export type ListMember = {
  profileId?: string;
  actorId?: string;
  role?: ListRole;
  initials: string;
  name: string;
  avatarUrl?: string | null;
};

export type ListRow = {
  id: string;
  name: string;
  context: ListContext;
  role: ListRole;
  description?: string | null;
  coverUrl?: string | null;
  ownerLine: string;
  ownerActorId?: string;
  members: ListMember[];
  memberCount: number;
  thingCount: number;
  doneCount: number;
  inProgressCount: number;
  unread: number;
  latestActivity: string;
  updatedAt: string;
  /** Machine-readable source used for ordering and <time dateTime>. */
  updatedAtIso?: string | null;
  color: string;
};
