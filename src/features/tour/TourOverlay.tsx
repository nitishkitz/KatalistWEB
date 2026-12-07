import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { stepNumber, type TourStep } from "./tour-steps";
import { computeCardLayout, spotlightBox, type Box, type CardLayout, type Size } from "./tour-geometry";
import { useTourTarget } from "./use-tour-target";
import "./tour.css";

export type TourOverlayProps = {
  steps: readonly TourStep[];
  index: number;
  reduceMotion: boolean;
  onNext: () => void;
  onBack: () => void;
  /** Esc, close button or "Skip tour" on a counted step. */
  onSkip: () => void;
  /** "Not now" on the welcome card. */
  onDecline: () => void;
  onFinish: (cta: "done" | "find-people") => void;
};

const FOCUSABLE = 'button:not([disabled]), [href], input, textarea, select, [tabindex]:not([tabindex="-1"])';

function useViewport(): Size {
  const [vp, setVp] = useState<Size>(() =>
    typeof window === "undefined" ? { width: 1280, height: 800 } : { width: window.innerWidth, height: window.innerHeight },
  );
  useEffect(() => {
    const onResize = () => setVp({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return vp;
}

function isEditable(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement).isContentEditable;
}

export function TourOverlay(props: TourOverlayProps) {
  const { steps, index, reduceMotion, onNext, onBack, onSkip, onDecline, onFinish } = props;
  const step = steps[index] ?? null;
  const target = useTourTarget(step, reduceMotion);
  const vp = useViewport();
  const cardRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [cardSize, setCardSize] = useState<Size | null>(null);
  const [interacted, setInteracted] = useState(false);
  const titleId = useId();
  const bodyId = useId();

  const interactedRef = useRef(false);
  useEffect(() => {
    interactedRef.current = false;
    setInteracted(false);
  }, [step?.id]);
  // Called from native capture listeners. Updating React state synchronously
  // there re-renders mid-event and makes the Magic Box's controlled textarea
  // drop the keystroke, so mark once and defer to the next frame.
  const markInteracted = useCallback(() => {
    if (interactedRef.current) return;
    interactedRef.current = true;
    window.requestAnimationFrame(() => setInteracted(true));
  }, []);

  // Measure the card (its height changes with copy and viewport width).
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setCardSize((prev) =>
        prev && Math.abs(prev.width - r.width) < 0.5 && Math.abs(prev.height - r.height) < 0.5
          ? prev
          : { width: r.width, height: r.height },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [step?.id]);

  const spot: Box | null = step && target.box ? spotlightBox(target.box, step.padding ?? 8, vp) : null;
  const layout: CardLayout | null =
    step && cardSize && target.settled
      ? computeCardLayout({ target: spot, card: cardSize, viewport: vp, preferred: step.placement })
      : null;
  const ready = Boolean(layout);
  const interactive = Boolean(step?.interactive && target.element);

  // Move focus into the card on every step so keyboard and screen-reader
  // users follow along; give it back to where it was when the tour ends.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => {
      if (previous && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  // Interactive steps ("Try typing something") put the caret straight into
  // the target instead, so typing works without an extra click.
  useEffect(() => {
    if (!ready) return;
    const editable = interactive
      ? target.element?.querySelector<HTMLElement>('textarea, input:not([type="file"]):not([type="hidden"]), [contenteditable="true"]')
      : null;
    (editable ?? primaryRef.current)?.focus({ preventScroll: true });
    // Only on arrival at a step, not on every target move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, step?.id, interactive]);

  // Keyboard: arrows move, Esc skips, Tab stays inside the card. Keys typed
  // into the (interactive) Magic Box are left alone.
  useEffect(() => {
    if (!step) return;
    const onKey = (event: KeyboardEvent) => {
      const card = cardRef.current;
      const active = document.activeElement;
      const inCard = Boolean(card && active && card.contains(active));
      const inTarget = Boolean(target.element && active && target.element.contains(active));
      if (inTarget && isEditable(active) && event.key !== "Escape") return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (step.kind === "intro") onDecline();
        else onSkip();
        return;
      }
      if (!inCard && active !== document.body) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        if (step.kind === "outro") onFinish("done");
        else onNext();
      } else if (event.key === "ArrowLeft" && step.kind === "step") {
        event.preventDefault();
        onBack();
      } else if (event.key === "Tab" && card) {
        const items = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        if (!inCard) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, target.element, onNext, onBack, onSkip, onDecline, onFinish]);

  // Interactive steps: typing is allowed, but nothing may be submitted or
  // picked (Enter, send/attach buttons, suggestions) -- the tour never
  // creates real data.
  useEffect(() => {
    const el = target.element;
    if (!interactive || !el) return;
    const inside = (event: Event) => event.target instanceof Node && el.contains(event.target);
    const blockKey = (event: KeyboardEvent) => {
      if (!inside(event)) return;
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        markInteracted();
      }
    };
    const blockPress = (event: Event) => {
      if (!inside(event)) return;
      const hit = (event.target as Element).closest('button, a, [role="option"], [role="button"], label, input[type="file"]');
      if (hit && el.contains(hit)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onInput = (event: Event) => {
      if (inside(event)) markInteracted();
    };
    const onSubmit = (event: Event) => {
      if (!inside(event)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", blockKey, true);
    window.addEventListener("pointerdown", blockPress, true);
    window.addEventListener("click", blockPress, true);
    window.addEventListener("submit", onSubmit, true);
    window.addEventListener("input", onInput, true);
    return () => {
      window.removeEventListener("keydown", blockKey, true);
      window.removeEventListener("pointerdown", blockPress, true);
      window.removeEventListener("click", blockPress, true);
      window.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("input", onInput, true);
    };
  }, [interactive, target.element, markInteracted]);

  if (!step || typeof document === "undefined") return null;

  const num = stepNumber(steps, index);
  const hasBack = index > 0 && steps[index - 1]?.kind === "step";
  const hole = spot ?? { top: vp.height / 2, left: vp.width / 2, width: 0, height: 0 };
  const radius = spot ? Math.min(target.radius + (step.padding ?? 8), 28) : 999;
  const body = interacted && step.interactedBody ? step.interactedBody : step.body;

  const cardStyle: CSSProperties = {};
  let arrow: { side: "top" | "bottom" | "left" | "right"; offset: number } | null = null;
  if (!layout) {
    cardStyle.top = 0;
    cardStyle.left = 0;
    cardStyle.visibility = "hidden";
  } else {
    cardStyle.top = layout.top;
    cardStyle.left = layout.left;
    if (layout.mode === "anchored") {
      const side = ({ top: "bottom", bottom: "top", left: "right", right: "left" } as const)[layout.placement];
      arrow = { side, offset: layout.arrowOffset };
    }
  }

  return createPortal(
    <div data-tour-overlay="" className="tour-root" data-motion={reduceMotion ? "reduced" : "full"}>
      {/* Dim everything except the spotlight; one element, so it glides. */}
      <div
        aria-hidden="true"
        className="tour-spotlight"
        data-ring={spot ? "on" : "off"}
        style={{
          transform: `translate(${hole.left}px, ${hole.top}px)`,
          width: hole.width,
          height: hole.height,
          borderRadius: radius,
        }}
      />

      {/* Click shields around (and, unless interactive, over) the spotlight. */}
      {spot ? (
        <>
          <div className="tour-shield" style={{ top: 0, left: 0, right: 0, height: spot.top }} />
          <div className="tour-shield" style={{ top: spot.top + spot.height, left: 0, right: 0, bottom: 0 }} />
          <div className="tour-shield" style={{ top: spot.top, left: 0, width: spot.left, height: spot.height }} />
          <div
            className="tour-shield"
            style={{ top: spot.top, left: spot.left + spot.width, right: 0, height: spot.height }}
          />
          {!interactive ? (
            <div
              className="tour-shield"
              style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }}
            />
          ) : null}
        </>
      ) : (
        <div className="tour-shield" style={{ inset: 0 }} />
      )}

      <div
        ref={cardRef}
        key={step.id}
        role="dialog"
        aria-modal={!interactive}
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className={cn(
          "tour-card fixed w-[min(380px,calc(100vw-32px))] rounded-[20px] border border-border/60 bg-card p-6 text-card-foreground katalist-elevation-dialog",
        )}
        style={cardStyle}
      >
        {arrow ? (
          <span
            aria-hidden="true"
            className="tour-arrow"
            data-side={arrow.side}
            style={arrow.side === "top" || arrow.side === "bottom" ? { left: arrow.offset } : { top: arrow.offset }}
          />
        ) : null}

        <button
          type="button"
          aria-label={step.kind === "intro" ? "Close, not now" : "Close tour"}
          onClick={step.kind === "intro" ? onDecline : step.kind === "outro" ? () => onFinish("done") : onSkip}
          className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        {num ? (
          <span className="inline-flex h-7 items-center rounded-full bg-[#ece7fe] px-3 text-[12px] font-semibold text-[#503188]">
            {num.n} of {num.total}
          </span>
        ) : null}
        <h2 id={titleId} className={cn("pr-8 text-[20px] font-semibold leading-tight tracking-tight", num && "mt-3")}>
          {step.title}
        </h2>
        <p id={bodyId} className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">
          {body}
        </p>

        <div className="mt-6 flex items-center justify-between gap-3">
          {step.kind === "intro" ? (
            <>
              <button
                type="button"
                onClick={onDecline}
                className="h-10 rounded-xl px-3 text-[13.5px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                Not now
              </button>
              <button ref={primaryRef} type="button" onClick={onNext} className="tour-primary">
                Start tour
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          ) : step.kind === "outro" ? (
            <>
              <button
                type="button"
                onClick={() => onFinish("find-people")}
                className="h-10 rounded-xl border border-border px-4 text-[13.5px] font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                Find people
              </button>
              <button ref={primaryRef} type="button" onClick={() => onFinish("done")} className="tour-primary">
                Done
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onSkip}
                className="text-[13.5px] font-medium text-muted-foreground underline underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                Skip tour
              </button>
              <div className="flex items-center gap-2">
                {hasBack ? (
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Previous step"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : null}
                <button ref={primaryRef} type="button" onClick={onNext} className="tour-primary">
                  Next
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <div aria-live="polite" className="sr-only">
        {num ? `Step ${num.n} of ${num.total}: ${step.title}` : step.title}
      </div>
    </div>,
    document.body,
  );
}
