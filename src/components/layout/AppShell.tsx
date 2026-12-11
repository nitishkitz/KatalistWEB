import type { ReactNode } from "react";
import "@/features/context/home-surfaces.css";
import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AppSidebar } from "./Sidebar";
import { TopNav } from "./TopNav";
import { PageHeader } from "./PageHeader";
import { useSession } from "@/hooks/useSession";
import { sanitizeRedirectTarget } from "@/lib/validate-redirect";
import katalistMark from "@/assets/katalist-mark.png.asset.json";
import { GhostCard } from "@/features/doorman/GhostCard";
import { MeetingReminderCard } from "@/features/lists/MeetingReminderCard";
import { AssignedThingAlerts } from "@/features/notifications/AssignedThingAlerts";
import { usePresence } from "@/features/people/presence";
import { GlobalThingContextMenu } from "@/features/thing-references/GlobalThingContextMenu";
import {
  requestMagicBoxFocus,
  revealGlobalMagicBox,
  tryHandleMagicBoxCapture,
} from "@/features/court/magic-box-entry";
import { GlobalMagicBoxHost } from "@/features/court/GlobalMagicBoxHost";
import { CoeyExplainPanel } from "@/features/coey-explain/CoeyExplainPanel";
import { useAppContext } from "@/features/context/use-app-context";
import { MobileContextSwitch } from "./MobileContextSwitch";

interface AppShellProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  noPadding?: boolean;
  /** Hide the global top navigation bar (e.g. focused full-screen workspaces). */
  hideTopNav?: boolean;
  /** Hide the mobile bottom navigation for focused detail screens. */
  hideBottomNav?: boolean;
  /** Opt in to the photographic personal Court surface. */
  courtSurface?: boolean;
  /** Approved photographic Home surfaces; never affects Work mode. */
  homeSurface?: "lists" | "buckets" | "nudges" | "me" | "team";
}

export function AppShell({
  title,
  subtitle,
  actions,
  children,
  noPadding,
  hideTopNav,
  hideBottomNav,
  courtSurface,
  homeSurface,
}: AppShellProps) {
  const { session, loading } = useSession();
  const { context } = useAppContext();
  const navigate = useNavigate();
  // Global database-change invalidation moved to RealtimeInvalidationProvider
  // (P7), mounted once at the root instead of once per AppShell instance --
  // route transitions (Court -> Lists -> Buckets -> Nudges, all AppShell-hosted)
  // no longer create/destroy a global owner on every navigation.
  // Track this client as online app-wide so the Team screen's presence is real.
  usePresence();

  useEffect(() => {
    if (!loading && !session) {
      // Keep the deep link so sign-in returns here. The auth route validates it again.
      const here = sanitizeRedirectTarget(window.location.pathname + window.location.search, "/");
      if (here === "/" || here.startsWith("/auth")) navigate({ to: "/auth", replace: true });
      else navigate({ to: "/auth", search: { redirect: here }, replace: true });
    }
  }, [loading, session, navigate]);

  useEffect(() => {
    const focusMagicBox = async (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      // Code Activity (and any registered dock) handles Cmd+K in place.
      if (await tryHandleMagicBoxCapture()) return;
      // Court / List Things already show a Magic Box — focus it without leaving the screen.
      if (requestMagicBoxFocus()) return;
      // Every other AppShell surface: open the global composer, scoped to the current route.
      await revealGlobalMagicBox();
    };
    window.addEventListener("keydown", focusMagicBox);
    return () => window.removeEventListener("keydown", focusMagicBox);
  }, []);

  if (loading || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <img src={katalistMark.url} alt="" className="h-14 w-14 animate-pulse opacity-60" />
      </div>
    );
  }

  return (
    <div
      data-app-context={context}
      data-court-theme={(courtSurface || homeSurface) && context === "home" ? "home" : undefined}
      data-home-surface={context === "home" ? homeSurface : undefined}
      className="katalist-app-shell flex min-h-screen w-full flex-col bg-background"
    >
      <GlobalThingContextMenu />
      <GlobalMagicBoxHost />
      <CoeyExplainPanel />
      {!hideTopNav && <TopNav />}
      {!hideTopNav && <MobileContextSwitch />}
      <AppSidebar hideBottomNav={hideBottomNav} />
      {/* mobile bottom tab bar only */}
      <main className={`flex-1 min-w-0 ${hideBottomNav ? "" : "pb-16 md:pb-0"}`}>
        {noPadding ? (
          children
        ) : (
          <div className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 px-4 pb-10 pt-4 md:px-8 md:pt-6">
            {title && <PageHeader title={title} subtitle={subtitle} actions={actions} />}
            {children}
          </div>
        )}
      </main>
      <GhostCard />
      <MeetingReminderCard />
      <AssignedThingAlerts />
    </div>
  );
}
