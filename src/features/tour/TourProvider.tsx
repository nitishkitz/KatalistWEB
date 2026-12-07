import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { toast } from "sonner";
import { useSession } from "@/hooks/useSession";
import { useMotionPreference } from "@/hooks/use-motion-preference";
import { useBlockWhile, useInteractionBlocker } from "@/components/katalist/use-interaction-blocker";
import { logTelemetryEvent, type TelemetryScope } from "@/lib/telemetry";
import { TourOverlay } from "./TourOverlay";
import { firstStepIndex, tourSteps } from "./tour-steps";
import { resetTours, resumeStep, shouldAutoOfferTour, withTourProgress, type TourId } from "./tour-state";
import { useTourState } from "./use-tour-state";
import { TourContext, useIsTourSupported, type TourContextValue, type TourSource } from "./use-tour";

/** The tour runs on Court only. */
const TOUR_PATH = "/";
const BLOCKER_REASON = "product-tour";
/** Court must look settled (no dialog, nothing else blocking) for this long before we offer. */
const OFFER_POLL_MS = 800;
const OFFER_CLEAR_POLLS = 2;
const REPLAY_START_DELAY_MS = 350;

type ActiveTour = { id: TourId; index: number; source: TourSource };
type PendingTour = { id: TourId; source: TourSource; mode: "restart" | "resume" };

const SCOPE: Record<TourSource, TelemetryScope> = {
  auto: "tour-auto",
  settings: "tour-settings",
  link: "tour-link",
};

function anotherDialogIsOpen(): boolean {
  const nodes = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]');
  for (const node of nodes) {
    if (node.closest("[data-tour-overlay]")) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return true;
  }
  return false;
}

function remindLater() {
  toast("You can start the tour again anytime from Me, then Help & tours.");
}

export function TourProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const navigate = useNavigate();
  const { state, ready, save } = useTourState();
  const { reduceMotion } = useMotionPreference();
  const { blockedReasons } = useInteractionBlocker();
  const supported = useIsTourSupported();

  const [active, setActive] = useState<ActiveTour | null>(null);
  const [pending, setPending] = useState<PendingTour | null>(null);
  const offeredRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useBlockWhile(Boolean(active), BLOCKER_REASON);

  const steps = useMemo(() => (active ? tourSteps(active.id) : []), [active]);
  const otherBlockers = blockedReasons.filter((r) => r !== BLOCKER_REASON).length;

  const log = useCallback(
    (category: "tour_offer" | "tour_start" | "tour_step" | "tour_skip" | "tour_complete" | "tour_cta", source: TourSource, step?: number) =>
      logTelemetryEvent({ category, outcome: "success", scope: SCOPE[source], step }),
    [],
  );

  // --- Auto-offer: once, on Court, after it has settled. -------------------
  useEffect(() => {
    if (!supported || pathname !== TOUR_PATH || !ready || !user || active || pending || offeredRef.current) return;
    if (!shouldAutoOfferTour(state, "court")) return;
    let clear = 0;
    const timer = window.setInterval(() => {
      const settled = otherBlockers === 0 && document.visibilityState === "visible" && !anotherDialogIsOpen();
      clear = settled ? clear + 1 : 0;
      if (clear < OFFER_CLEAR_POLLS) return;
      window.clearInterval(timer);
      offeredRef.current = true;
      setActive({ id: "court", index: 0, source: "auto" });
      log("tour_offer", "auto");
    }, OFFER_POLL_MS);
    return () => window.clearInterval(timer);
  }, [supported, pathname, ready, user, active, pending, state, otherBlockers, log]);

  // --- Requested starts (Settings, /onboarding link). ----------------------
  useEffect(() => {
    if (!pending || !ready || !supported || pathname !== TOUR_PATH || active) return;
    const timer = window.setTimeout(() => {
      const list = tourSteps(pending.id);
      const index = pending.mode === "resume" ? Math.max(resumeStep(stateRef.current, pending.id, list.length), firstStepIndex(list)) : firstStepIndex(list);
      offeredRef.current = true;
      setPending(null);
      setActive({ id: pending.id, index, source: pending.source });
      save(withTourProgress(stateRef.current, pending.id, "in_progress", index));
      log("tour_start", pending.source);
      log("tour_step", pending.source, index);
    }, REPLAY_START_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pending, ready, supported, pathname, active, save, log]);

  // --- Leaving Court pauses the tour where it was. -------------------------
  useEffect(() => {
    if (!active || pathname === TOUR_PATH) return;
    if (active.index > 0) save(withTourProgress(stateRef.current, active.id, "in_progress", active.index));
    setActive(null);
  }, [pathname, active, save]);

  // --- Desktop only: shrinking below 1024 px pauses the tour where it was. -
  useEffect(() => {
    if (!active || supported) return;
    if (active.index > 0) save(withTourProgress(stateRef.current, active.id, "in_progress", active.index));
    setActive(null);
  }, [supported, active, save]);

  const goTo = useCallback(
    (index: number) => {
      if (!active) return;
      const fromIntro = steps[active.index]?.kind === "intro";
      setActive({ ...active, index });
      // Status changes go to the database; step-by-step progress stays local.
      save(withTourProgress(stateRef.current, active.id, "in_progress", index), { remote: fromIntro });
      if (fromIntro) log("tour_start", active.source);
      log("tour_step", active.source, index);
    },
    [active, steps, save, log],
  );

  const onNext = useCallback(() => {
    if (active && active.index + 1 < steps.length) goTo(active.index + 1);
  }, [active, steps.length, goTo]);

  const onBack = useCallback(() => {
    if (active && active.index > 0) goTo(active.index - 1);
  }, [active, goTo]);

  const onSkip = useCallback(() => {
    if (!active) return;
    save(withTourProgress(stateRef.current, active.id, "skipped", active.index));
    log("tour_skip", active.source, active.index);
    setActive(null);
    remindLater();
  }, [active, save, log]);

  const onDecline = useCallback(() => {
    if (!active) return;
    save(withTourProgress(stateRef.current, active.id, "skipped", 0));
    log("tour_skip", active.source, 0);
    setActive(null);
    remindLater();
  }, [active, save, log]);

  const onFinish = useCallback(
    (cta: "done" | "find-people") => {
      if (!active) return;
      save(withTourProgress(stateRef.current, active.id, "completed", active.index));
      log("tour_complete", active.source);
      setActive(null);
      if (cta === "find-people") {
        log("tour_cta", active.source);
        void navigate({ to: "/team", search: { openContacts: true } });
      }
    },
    [active, save, log, navigate],
  );

  const requestTour = useCallback<TourContextValue["requestTour"]>(
    (id, { source, mode, replace }) => {
      if (!supported) {
        toast("The tour is available on screens 1024 px wide or larger.");
        return;
      }
      setActive(null);
      setPending({ id, source, mode });
      if (pathname !== TOUR_PATH) void navigate({ to: TOUR_PATH, replace });
    },
    [supported, pathname, navigate],
  );

  const resetAll = useCallback(() => {
    save(resetTours(stateRef.current));
    offeredRef.current = false; // the welcome offer appears again on the next Court visit
  }, [save]);

  const value = useMemo<TourContextValue>(
    () => ({ state, ready, isActive: Boolean(active), supported, requestTour, resetAll }),
    [state, ready, active, supported, requestTour, resetAll],
  );

  return (
    <TourContext.Provider value={value}>
      {children}
      {active && supported && pathname === TOUR_PATH && steps.length > 0 ? (
        <TourOverlay
          steps={steps}
          index={Math.min(active.index, steps.length - 1)}
          reduceMotion={reduceMotion}
          onNext={onNext}
          onBack={onBack}
          onSkip={onSkip}
          onDecline={onDecline}
          onFinish={onFinish}
        />
      ) : null}
    </TourContext.Provider>
  );
}
