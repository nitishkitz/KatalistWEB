import type * as React from "react";
import { Folder, List as ListIcon } from "lucide-react";
import type { BucketCard } from "@/domain/bucket";

/**
 * 8 Dec plan, section 3: where a Thing lives, as two metadata rows. The Bucket row
 * comes first and the List row sits below it; each row shows only when it applies.
 *   Bucket: "/" → bucket icon → bucket name(s)
 *   List:   "#" → list icon → list name
 * The marks match the Magic Box tags (/Bucket, #List) so the same Thing reads the
 * same way where it is written and where it is shown.
 */
export function ThingWhereRows({
  buckets,
  listName,
  className,
}: {
  buckets: Pick<BucketCard, "id" | "name">[];
  listName?: string | null;
  className?: string;
}): React.ReactNode {
  const list = listName?.trim() ? listName.trim() : null;
  if (!buckets.length && !list) return null;
  return (
    <dl data-detail-region="where" className={className ?? "space-y-1.5"}>
      {buckets.length ? (
        <WhereRow label="Bucket" mark="/" icon={<Folder className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}>
          {buckets.map((bucket) => bucket.name).join(", ")}
        </WhereRow>
      ) : null}
      {list ? (
        <WhereRow label="List" mark="#" icon={<ListIcon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}>
          {list}
        </WhereRow>
      ) : null}
    </dl>
  );
}

/** The value half of a row ("/ ▢ Name" or "# ≡ Name"), for layouts that bring their own label. */
export function ThingWhereValue({ kind, name }: { kind: "bucket" | "list"; name: string }): React.ReactNode {
  const Icon = kind === "bucket" ? Folder : ListIcon;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-foreground">
      <span aria-hidden="true" className="font-mono text-[12px] text-muted-foreground">{kind === "bucket" ? "/" : "#"}</span>
      <Icon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
      <span className="truncate">{name}</span>
    </span>
  );
}

function WhereRow({
  label,
  mark,
  icon,
  children,
}: {
  label: string;
  mark: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-7 items-center gap-3 text-[12px]">
      <dt className="w-14 shrink-0 text-[#3a4675]">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
        <span aria-hidden="true" className="font-mono text-[12px] text-muted-foreground">{mark}</span>
        {icon}
        <span className="truncate">{children}</span>
      </dd>
    </div>
  );
}
