import { useEffect, useRef } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Logo } from "@/components/katalist/Logo";
import { useSession } from "@/hooks/useSession";
import { useTour } from "@/features/tour/use-tour";

export const Route = createFileRoute("/onboarding")({
  component: OnboardingRedirect,
});

/**
 * The old full-page onboarding carousel is replaced by the in-app product
 * tour (src/features/tour), which highlights the real Court controls.
 * This route stays so existing links keep working: it signs people in if
 * needed, then opens Court with the tour running. The "Find people" step
 * lives on as the tour's closing call to action.
 */
function OnboardingRedirect() {
  const navigate = useNavigate();
  const { session, loading } = useSession();
  const { requestTour, supported } = useTour();
  const started = useRef(false);

  useEffect(() => {
    if (loading) return;
    if (!session) {
      navigate({ to: "/auth", search: { redirect: "/onboarding" }, replace: true });
      return;
    }
    if (started.current) return;
    started.current = true;
    if (!supported) {
      void navigate({ to: "/", replace: true });
      return;
    }
    requestTour("court", { source: "link", mode: "restart", replace: true });
  }, [loading, session, navigate, requestTour, supported]);

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-background px-6 py-6 sm:py-8">
      <Logo />
    </div>
  );
}
