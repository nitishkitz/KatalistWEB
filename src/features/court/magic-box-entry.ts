export const MAGIC_BOX_FOCUS_EVENT = "katalist:focus-magic-box";

/**
 * Focus the currently visible Magic Box. Returns true when a mounted, on-screen
 * composer took focus so callers can skip opening Court or the global overlay.
 */
export function requestMagicBoxFocus(): boolean {
  if (typeof window === "undefined") return false;
  window.dispatchEvent(new Event(MAGIC_BOX_FOCUS_EVENT));
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    active.getAttribute("aria-label") === "Magic Box" &&
    active.getClientRects().length > 0
  );
}

/**
 * A screen that already owns a List-scoped Magic Box (the Code Activity workspace) can register one handler here. The global
 * shortcut and every "Create Thing" button call the same function, so there is one behaviour: reveal that composer in place,
 * focus it, and do not navigate. With no handler registered, callers fall back to focusing a visible Magic Box or opening
 * the global overlay.
 */
type CaptureHandler = () => boolean | Promise<boolean>;
let handler: CaptureHandler | null = null;

/** Returns the function that removes this registration. Only the most recent registration is active. */
export function registerMagicBoxHandler(next: CaptureHandler): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

/** True when a registered screen handled the request. False means the caller should focus or open the global composer. */
export async function tryHandleMagicBoxCapture(): Promise<boolean> {
  const current = handler;
  if (!current) return false;
  try {
    return (await current()) === true;
  } catch {
    return false;
  }
}

/**
 * AppShell mounts one global Magic Box host. Screens without a docked composer call this so Cmd+K (and "Add to Magic Box")
 * reveal it in place with the current route's destination — no navigation to Court.
 */
type RevealHandler = () => boolean | Promise<boolean>;
let globalReveal: RevealHandler | null = null;

export function registerGlobalMagicBoxReveal(next: RevealHandler): () => void {
  globalReveal = next;
  return () => {
    if (globalReveal === next) globalReveal = null;
  };
}

/** True when the global host opened (or re-focused) its composer. */
export async function revealGlobalMagicBox(): Promise<boolean> {
  const current = globalReveal;
  if (!current) return false;
  try {
    return (await current()) === true;
  } catch {
    return false;
  }
}

/**
 * Destination-aware insertion of Thing references. A Magic Box that is visible consumes the request through the same
 * validation and dedupe path as paste. When none is visible the request stays queued, so the Magic Box that mounts after
 * the global host opens (or Court, as a last resort) picks it up; callers should reveal the global host when this returns false.
 */
export const MAGIC_BOX_REFERENCES_EVENT = "katalist:magic-box-references";
type ReferenceInsertion = { thingId: string; version: 1 };
let pendingReferences: ReferenceInsertion[] = [];
let referencesConsumed = false;

export function requestMagicBoxReferences(refs: ReferenceInsertion[]): boolean {
  if (typeof window === "undefined" || refs.length === 0) return false;
  pendingReferences = [...pendingReferences, ...refs];
  referencesConsumed = false;
  window.dispatchEvent(new Event(MAGIC_BOX_REFERENCES_EVENT));
  return referencesConsumed;
}

/** Called by a visible Magic Box. Drains the queue once and marks the request handled. */
export function takePendingMagicBoxReferences(): ReferenceInsertion[] {
  const taken = pendingReferences;
  pendingReferences = [];
  if (taken.length) referencesConsumed = true;
  return taken;
}

/**
 * "Ask a follow-up" from the Coey explain panel: opens the Magic Box assistant with the file's explanation attached as a
 * text source and a starter question. Same queue pattern as references: a visible Magic Box takes it now; otherwise it
 * stays queued for the Magic Box the global host reveals. Returns true when a visible Magic Box took it.
 */
export const COEY_ASK_EVENT = "katalist:coey-ask";
export type CoeyAskRequest = {
  question: string;
  source: { id: string; name: string; text: string; partial: boolean };
};
let pendingAsk: CoeyAskRequest | null = null;
let askConsumed = false;

export function requestCoeyAsk(request: CoeyAskRequest): boolean {
  if (typeof window === "undefined") return false;
  pendingAsk = request;
  askConsumed = false;
  window.dispatchEvent(new Event(COEY_ASK_EVENT));
  return askConsumed;
}

export function takePendingCoeyAsk(): CoeyAskRequest | null {
  const taken = pendingAsk;
  pendingAsk = null;
  if (taken) askConsumed = true;
  return taken;
}
