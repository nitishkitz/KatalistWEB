import { format } from "date-fns";
import { Compass, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useTour } from "@/features/tour/use-tour";
import { stepNumber, tourSteps } from "@/features/tour/tour-steps";
import { canResumeTour, tourProgress } from "@/features/tour/tour-state";

/** Me → Help & tours: replay or resume the Court tour, or reset all tour progress. */
export function TourSettings() {
  const { state, ready, requestTour, resetAll, supported } = useTour();
  const steps = tourSteps("court");
  const progress = tourProgress(state, "court");
  const resumable = canResumeTour(state, "court", steps.length);
  const paused = stepNumber(steps, Math.min(progress.step, steps.length - 1));
  const when = progress.at ? format(new Date(progress.at), "d MMM yyyy") : null;

  const status = !ready
    ? "Checking…"
    : progress.status === "completed"
      ? `Completed${when ? ` on ${when}` : ""}`
      : progress.status === "skipped" || progress.status === "in_progress"
        ? paused
          ? `Stopped at step ${paused.n} of ${paused.total}`
          : "Skipped"
        : "Not started";

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border/70 bg-card p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-[#975ee2]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-foreground">Katalist tour</h2>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              A one-minute guided look at Court: the Magic Box, your lanes, Catch and Sort, With Others, Catch Up,
              and switching between Work and Home.
            </p>
            <p className="pt-1 text-[12px] font-medium text-foreground" aria-live="polite">
              {status}
            </p>
            {!supported ? (
              <p className="text-[12px] text-muted-foreground">
                The tour runs on the desktop Court. Open Katalist on a screen 1024 px wide or larger to take it.
              </p>
            ) : null}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!ready || !supported}
            onClick={() => requestTour("court", { source: "settings", mode: "restart" })}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13px] font-medium text-primary-foreground outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            Replay tour
          </button>
          {resumable && supported ? (
            <button
              type="button"
              onClick={() => requestTour("court", { source: "settings", mode: "resume" })}
              className="inline-flex h-9 items-center rounded-lg border border-border px-4 text-[13px] font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              Resume{paused ? ` at step ${paused.n}` : ""}
            </button>
          ) : null}
        </div>
      </div>

      <div className="rounded-2xl border border-border/70 bg-card p-5">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-foreground">Reset tours</h2>
            <p className="text-xs text-muted-foreground">
              Clear tour progress so the welcome tour is offered again the next time you open Court.
            </p>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button
                type="button"
                disabled={!ready}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 text-[13px] font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reset tour progress?</AlertDialogTitle>
                <AlertDialogDescription>
                  The welcome tour will be offered again the next time you open Court. Your Things are not affected.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    resetAll();
                    toast.success("Tour progress reset.");
                  }}
                >
                  Reset
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
    </div>
  );
}
