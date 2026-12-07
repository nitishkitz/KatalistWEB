import { format } from "date-fns";
import { Ban } from "lucide-react";
import { toast } from "sonner";
import { PersonAvatar } from "@/components/katalist/PersonAvatar";
import { domainErrorMessage } from "@/lib/domain-error";
import { useBlockedPeople, type BlockedPerson } from "./use-blocked-people";

const unblockClass =
  "inline-flex h-8 shrink-0 items-center rounded-[9px] border border-[#ebecf7] px-2.5 text-[12px] font-medium text-[#8487a7] hover:border-[#975ee2] hover:text-[#975ee2] disabled:opacity-50";

function blockedOn(at: string | null): string {
  if (!at || !Number.isFinite(Date.parse(at))) return "Blocked";
  return `Blocked ${format(new Date(at), "d MMM yyyy")}`;
}

/** Me → Privacy: the people I have blocked (Team → Contacts → Block), with Unblock. */
export function BlockedPeopleSettings() {
  const blocks = useBlockedPeople();
  if (!blocks.live || !blocks.available) return null;

  const unblock = (person: BlockedPerson) => {
    const first = person.name.split(" ")[0];
    void blocks.unblock(person.profileId).then(
      () => toast.success(`${first} is unblocked. They can send you requests again.`),
      (err: unknown) => toast.error(domainErrorMessage(err)),
    );
  };

  return (
    <div className="rounded-2xl border border-border/70 bg-card p-5 space-y-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Ban className="h-4 w-4 text-[#975ee2]" />
          <h2 className="text-sm font-semibold text-foreground">Blocked people</h2>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Blocked people can’t send you requests, Things or messages. Unblocking doesn’t reconnect you.
        </p>
      </div>
      {blocks.loading ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : blocks.error ? (
        <div className="flex items-center gap-3">
          <p className="text-xs text-muted-foreground">Couldn’t load blocked people.</p>
          <button type="button" className={unblockClass} onClick={() => void blocks.retry()}>Try again</button>
        </div>
      ) : blocks.people.length === 0 ? (
        <p className="text-xs text-muted-foreground">You haven’t blocked anyone.</p>
      ) : (
        <ul className="divide-y divide-border/60" aria-label="Blocked people">
          {blocks.people.map((person) => (
            <li key={person.profileId} className="flex items-center gap-3 py-2.5">
              <PersonAvatar name={person.name} size={32} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-foreground">{person.name}</p>
                <p className="text-[12px] text-muted-foreground">{blockedOn(person.blockedAt)}</p>
              </div>
              <button
                type="button"
                className={unblockClass}
                disabled={blocks.unblockingId === person.profileId}
                onClick={() => unblock(person)}
                aria-label={`Unblock ${person.name}`}
              >
                Unblock
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
