import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";

/**
 * QR sign-in (web side). Asks the server for a request, draws its QR code, and
 * polls until the Katalist phone app approves it. A code lives 2 minutes; an
 * expired one is replaced automatically a few times, then the page waits for a
 * click so an idle tab does not keep asking.
 */
export type QrState =
  | { status: "loading" }
  | { status: "showing"; image: string; expiresAt: number }
  | { status: "approved" }
  | { status: "paused" }
  | { status: "error"; message: string };

const POLL_MS = 2000;
const AUTO_REFRESHES = 4;

export function useQrSignIn(onApproved: (tokenHash: string) => void, { enabled = true } = {}) {
  const [state, setState] = useState<QrState>({ status: "loading" });
  const request = useRef<{ id: string; secret: string } | null>(null);
  const generation = useRef(0);
  const refreshes = useRef(0);
  const approvedRef = useRef(onApproved);
  approvedRef.current = onApproved;

  const start = useCallback(async () => {
    const gen = ++generation.current;
    request.current = null;
    setState({ status: "loading" });
    try {
      const res = await fetch("/api/auth/qr-start", { method: "POST" });
      const data = (await res.json()) as { id?: string; secret?: string; expires_at?: string; qr?: string; error?: string };
      if (gen !== generation.current) return;
      if (!res.ok || !data.id || !data.secret || !data.qr) {
        setState({ status: "error", message: data.error || "Couldn’t make a sign-in code. Try again." });
        return;
      }
      const image = await QRCode.toDataURL(data.qr, { margin: 1, width: 480, errorCorrectionLevel: "M", color: { dark: "#14123A", light: "#FFFFFF" } });
      if (gen !== generation.current) return;
      request.current = { id: data.id, secret: data.secret };
      setState({ status: "showing", image, expiresAt: Date.parse(data.expires_at ?? "") || Date.now() + 120_000 });
    } catch {
      if (gen === generation.current) setState({ status: "error", message: "Couldn’t reach Katalist. Check your connection and try again." });
    }
  }, []);

  const refresh = useCallback(() => {
    refreshes.current = 0;
    void start();
  }, [start]);

  useEffect(() => {
    if (!enabled) return;
    void start();
    return () => {
      generation.current += 1;
    };
  }, [enabled, start]);

  useEffect(() => {
    if (!enabled || state.status !== "showing") return;
    let stopped = false;
    const gen = generation.current;
    const tick = async () => {
      const req = request.current;
      if (stopped || !req) return;
      try {
        const res = await fetch("/api/auth/qr-poll", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(req),
        });
        const data = (await res.json()) as { status?: string; token_hash?: string };
        if (stopped || gen !== generation.current) return;
        if (data.status === "approved" && data.token_hash) {
          request.current = null;
          setState({ status: "approved" });
          approvedRef.current(data.token_hash);
          return;
        }
        if (data.status === "expired" || res.status === 404) {
          if (refreshes.current < AUTO_REFRESHES) {
            refreshes.current += 1;
            void start();
          } else {
            setState({ status: "paused" });
          }
          return;
        }
      } catch {
        // A dropped poll is retried on the next tick.
      }
      if (!stopped) timer = setTimeout(() => void tick(), POLL_MS);
    };
    let timer = setTimeout(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [enabled, state, start]);

  return { state, refresh };
}
