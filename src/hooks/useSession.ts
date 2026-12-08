import { callUngeneratedRpc } from "@/integrations/supabase/rpcs";
import { useEffect, useState, useCallback } from "react";
import type { Session, User } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import { demoEnabled } from "@/lib/demo-flag";
import { localFixedOtpEnabled } from "@/lib/fixed-otp";
import type { LocalPersona } from "@/lib/auth/local-user";

export type DemoPersona = LocalPersona;

export const DEMO_PERSONAS: DemoPersona[] = [
  {
    key: "priya",
    name: "Priya Sharma",
    role: "Operations Manager",
    phone: "+919000000001",
    email: "priya.sharma@katalist-demo.test",
    initials: "PS",
    color: "bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300",
    avatarUrl: "/avatars/priya.jpg",
  },
  {
    key: "arjun",
    name: "Arjun Mehta",
    role: "Product Designer",
    phone: "+919000000002",
    email: "arjun.mehta@katalist-demo.test",
    initials: "AM",
    color: "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300",
    avatarUrl: "/avatars/arjun.jpg",
  },
  {
    key: "sarah",
    name: "Sarah Kapoor",
    role: "Marketing Lead",
    phone: "+919000000003",
    email: "sarah.kapoor@katalist-demo.test",
    initials: "SK",
    color: "bg-pink-100 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300",
    avatarUrl: "/avatars/sarah.jpg",
  },
  {
    key: "mike",
    name: "Mike Fernandes",
    role: "Engineering Lead",
    phone: "+919000000004",
    email: "mike.fernandes@katalist-demo.test",
    initials: "MF",
    color: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    avatarUrl: "/avatars/mike.jpg",
  },
  {
    key: "neha",
    name: "Neha Rao",
    role: "Office Operations",
    phone: "+919000000005",
    email: "neha.rao@katalist-demo.test",
    initials: "NR",
    color: "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
    avatarUrl: "/avatars/neha.jpg",
  },
];

const DEMO_STORAGE_KEY = "katalist_demo_session";
const LOCAL_OTP_STORAGE_KEY = "katalist_local_otp_session";
const AUTH_EVENT_NAME = "katalist_auth_state_change";

function sessionStorageKey(): string {
  return demoEnabled() ? DEMO_STORAGE_KEY : LOCAL_OTP_STORAGE_KEY;
}

function createDemoSession(persona: DemoPersona): Session {
  const user: User = {
    id: `demo-${persona.key}`,
    app_metadata: { provider: "demo" },
    user_metadata: {
      display_name: persona.name,
      full_name: persona.name,
      name: persona.name,
      role_label: persona.role,
      initials: persona.initials,
      avatar_color: persona.color,
      phone: persona.phone,
      persona_key: persona.key,
      actor_id: `p-${persona.key}`,
      age: persona.age,
      occupation: persona.occupation,
      avatar_url: persona.avatarUrl,
    },
    aud: "authenticated",
    created_at: new Date().toISOString(),
    email: persona.email,
    phone: persona.phone,
    role: "authenticated",
    updated_at: new Date().toISOString(),
  };

  return {
    access_token: `demo-access-token-${persona.key}`,
    refresh_token: `demo-refresh-token-${persona.key}`,
    expires_in: 3600 * 24 * 30,
    expires_at: Math.floor(Date.now() / 1000) + 3600 * 24 * 30,
    token_type: "bearer",
    user,
  };
}

export function getStoredDemoSession(): Session | null {
  if (typeof window === "undefined") return null;
  if (!demoEnabled() && !localFixedOtpEnabled()) return null;
  try {
    const raw = localStorage.getItem(sessionStorageKey());
    if (!raw) return null;
    const persona: DemoPersona = JSON.parse(raw);
    return createDemoSession(persona);
  } catch {
    return null;
  }
}

export function signInAsDemo(persona: DemoPersona) {
  if (!demoEnabled() && !localFixedOtpEnabled()) return;
  if (typeof window !== "undefined") {
    localStorage.setItem(sessionStorageKey(), JSON.stringify(persona));
    window.dispatchEvent(new CustomEvent(AUTH_EVENT_NAME));
  }
}

export async function signOutAll() {
  if (typeof window !== "undefined") {
    localStorage.removeItem(DEMO_STORAGE_KEY);
    localStorage.removeItem(LOCAL_OTP_STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(AUTH_EVENT_NAME));
  }
  // While still signed in: remove this browser's push token so it stops getting the account's pushes.
  try {
    const { unregisterPushToken } = await import("@/features/push/push-registration");
    await unregisterPushToken();
  } catch {
    /* best effort */
  }
  try {
    await supabase.auth.signOut();
  } catch (err) {
    console.warn("Supabase signOut error:", err);
  }
}

/**
 * Client-side session state. Supports both Supabase Auth sessions
 * and 1-click Demo Persona sessions for instant development/testing.
 */
const deviceLimitChecked = new Set<string>();

/**
 * Each account may be signed in on one phone and one computer (user decision,
 * 8 Dec 2026). Right after a sign-in the server signs out any OLDER computer
 * session (keep_one_phone_one_computer); a newer one is never touched. SIGNED_IN
 * also fires on tab refocus, so this runs once per access-token session per page
 * load. A server without the new function falls back to the older device limit.
 */
function enforceDeviceLimitOnce(accessToken: string) {
  let sessionId = "";
  try {
    sessionId = JSON.parse(atob(accessToken.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))).session_id ?? "";
  } catch {
    return;
  }
  if (!sessionId || deviceLimitChecked.has(sessionId)) return;
  deviceLimitChecked.add(sessionId);
  void Promise.resolve(callUngeneratedRpc("keep_one_phone_one_computer"))
    .then((result) => {
      const message = (result as { error?: { message?: string; code?: string } | null } | undefined)?.error;
      if (message && (message.code === "PGRST202" || /keep_one_phone_one_computer|schema cache/i.test(message.message ?? ""))) {
        return callUngeneratedRpc("enforce_device_limit", { p_max: 3 });
      }
      return result;
    })
    .catch(() => {
      // Best effort: a missing migration or a network blip must never block sign-in.
    });
  watchForRemoteSignOut();
}

/**
 * When the phone signs this computer out (Linked devices on the phone), the server
 * deletes this browser's session, but the access token stays valid until it
 * expires. So once a minute, and whenever the tab comes back into view, ask the
 * Auth server whether the session still exists; when it says the session is
 * gone, sign out locally. Network errors and other failures are ignored.
 */
let remoteSignOutWatch: ReturnType<typeof setInterval> | null = null;

export function isSessionGoneError(error: { status?: number; code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "session_not_found") return true;
  return (error.status === 401 || error.status === 403) && /session.*(not found|does not exist)/i.test(error.message ?? "");
}

export async function checkSessionStillLive(): Promise<boolean> {
  if (getStoredDemoSession()) return true;
  const { data } = await supabase.auth.getSession();
  if (!data.session) return true;
  try {
    const { error } = await supabase.auth.getUser();
    if (isSessionGoneError(error as { status?: number; code?: string; message?: string } | null)) {
      await supabase.auth.signOut({ scope: "local" });
      return false;
    }
  } catch {
    /* offline or Auth unreachable: try again later */
  }
  return true;
}

function watchForRemoteSignOut() {
  if (remoteSignOutWatch || typeof window === "undefined") return;
  const check = () => {
    if (document.visibilityState === "visible") void checkSessionStillLive();
  };
  remoteSignOutWatch = setInterval(check, 60_000);
  // Node (tests, SSR tooling) must not stay alive for this timer.
  (remoteSignOutWatch as unknown as { unref?: () => void }).unref?.();
  document.addEventListener("visibilitychange", check);
}

export function useSession() {
  // Preview hooks must know their synthetic identity on the first render;
  // otherwise enabled read queries can fire before the effect resolves it.
  const [session, setSession] = useState<Session | null>(() => getStoredDemoSession());
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(() => {
    const demo = getStoredDemoSession();
    if (demo) {
      setSession(demo);
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    }).catch(() => {
      // A rejected session read is not an endless loading state. Subsequent
      // auth events or a new sign-in can still restore the session normally.
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    let active = true;

    // Listen to Supabase auth events
    const { data: subscription } = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return;
      if (event === "SIGNED_IN" && next && !getStoredDemoSession()) enforceDeviceLimitOnce(next.access_token);
      const demo = getStoredDemoSession();
      if (demo) {
        setSession(demo);
      } else {
        setSession(next);
      }
      setLoading(false);
    });

    // Listen to custom demo auth events and cross-tab storage changes
    const handleCustomAuthChange = () => {
      if (!active) return;
      refreshSession();
    };

    window.addEventListener(AUTH_EVENT_NAME, handleCustomAuthChange);
    window.addEventListener("storage", handleCustomAuthChange);

    // Initial check
    refreshSession();

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
      window.removeEventListener(AUTH_EVENT_NAME, handleCustomAuthChange);
      window.removeEventListener("storage", handleCustomAuthChange);
    };
  }, [refreshSession]);

  return {
    session,
    user: session?.user ?? null,
    loading,
    isDemo: session?.user?.app_metadata?.provider === "demo",
    signInAsDemo,
    signOut: signOutAll,
  };
}
