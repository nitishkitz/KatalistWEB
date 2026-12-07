import { createContext, useContext, useSyncExternalStore } from "react";
import type { TourId, TourState } from "./tour-state";
import { DESKTOP_MIN_WIDTH } from "./tour-steps";

export type TourSource = "auto" | "settings" | "link";

export type TourContextValue = {
  state: TourState;
  ready: boolean;
  isActive: boolean;
  /** The tour is desktop-only (Court's 1024 px desktop layout). */
  supported: boolean;
  /** Opens Court (if needed) and starts the tour there. */
  requestTour: (
    id: TourId,
    options: { source: TourSource; mode: "restart" | "resume"; replace?: boolean },
  ) => void;
  resetAll: () => void;
};

export const TourContext = createContext<TourContextValue | null>(null);

export function useTour(): TourContextValue {
  const value = useContext(TourContext);
  if (!value) throw new Error("useTour must be used within TourProvider");
  return value;
}

/** Safe outside the provider (returns false), for surfaces that only need to stand back. */
export function useIsTourActive(): boolean {
  return useContext(TourContext)?.isActive ?? false;
}

const QUERY = `(min-width: ${DESKTOP_MIN_WIDTH}px)`;

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function snapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia(QUERY).matches;
}

/** True on the desktop Court layout, where the tour runs. */
export function useIsTourSupported(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => true);
}
