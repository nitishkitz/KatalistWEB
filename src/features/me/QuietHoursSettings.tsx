import { Moon } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { DEFAULT_QUIET_WINDOW, formatHour, useQuietHours, type QuietWindow } from "./use-quiet-hours";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const select = "h-9 rounded-lg border border-border bg-background px-2 text-[13px] disabled:opacity-50";

/**
 * Quiet hours, saved to your notification_prefs row. The server applies them to Coey's automatic
 * nudges, the morning brief and the spring clean (run_nudge_escalation), not to every push.
 */
export function QuietHoursSettings({ timezone }: { timezone?: string | null }) {
  const quiet = useQuietHours();
  if (!quiet.live) return null;

  const persist = (next: QuietWindow | null, done: string) => {
    void quiet.save(next).then(
      () => toast.success(done),
      (err: unknown) => toast.error(err instanceof Error ? err.message : "Couldn’t save quiet hours. Try again."),
    );
  };
  const on = quiet.window !== null;
  const window = quiet.window ?? DEFAULT_QUIET_WINDOW;
  const disabled = quiet.loading || quiet.saving || !quiet.available;
  const changeHour = (part: "start" | "end", hour: number) => {
    const next = { ...window, [part]: hour };
    if (next.start === next.end) {
      toast.error("Choose different start and end hours.");
      return;
    }
    persist(next, `Quiet from ${formatHour(next.start)} to ${formatHour(next.end)}`);
  };

  return (
    <div className="rounded-2xl border border-border/70 bg-card p-5 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Moon className="h-4 w-4 text-[#975ee2]" />
            <h2 className="text-sm font-semibold text-foreground">Quiet hours</h2>
          </div>
          <p className="text-xs text-muted-foreground max-w-lg leading-relaxed">
            {quiet.available
              ? `Coey sends no automatic nudges or briefs during these hours${timezone ? `, in ${timezone}` : ""}.`
              : "Quiet hours aren’t available yet."}
          </p>
        </div>
        <Switch
          aria-label="Quiet hours"
          checked={on}
          disabled={disabled}
          onCheckedChange={(checked) =>
            persist(checked ? DEFAULT_QUIET_WINDOW : null, checked
              ? `Quiet from ${formatHour(DEFAULT_QUIET_WINDOW.start)} to ${formatHour(DEFAULT_QUIET_WINDOW.end)}`
              : "Quiet hours off")}
        />
      </div>
      {on ? (
        <div className="grid grid-cols-2 gap-3 text-[13px]">
          <label className="flex flex-col gap-1">
            From
            <select className={select} value={window.start} disabled={disabled} onChange={(e) => changeHour("start", Number(e.target.value))}>
              {HOURS.map((hour) => <option key={hour} value={hour}>{formatHour(hour)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Until
            <select className={select} value={window.end} disabled={disabled} onChange={(e) => changeHour("end", Number(e.target.value))}>
              {HOURS.map((hour) => <option key={hour} value={hour}>{formatHour(hour)}</option>)}
            </select>
          </label>
        </div>
      ) : null}
    </div>
  );
}
