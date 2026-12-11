import { useSyncExternalStore } from "react";
import type { ExplainFileRef } from "./file-ref";

/**
 * Which file the single, app-wide Coey explain panel is showing. Any screen calls `openExplain(ref)`;
 * AppShell mounts the panel once and reads this store. `nonce` changes on every open, so clicking the
 * same file again restarts cleanly.
 */
export type ExplainRequest = { ref: ExplainFileRef; nonce: number };

let current: ExplainRequest | null = null;
let nonce = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openExplain(ref: ExplainFileRef): void {
  current = { ref, nonce: ++nonce };
  emit();
}

export function closeExplain(): void {
  current = null;
  emit();
}

export function useExplainRequest(): ExplainRequest | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => null,
  );
}
