import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createPortal } from "react-dom";
import { useRouterState } from "@tanstack/react-router";
import { X } from "lucide-react";
import { MagicBox } from "@/features/court/MagicBox";
import {
  MAGIC_BOX_REFERENCES_EVENT,
  COEY_ASK_EVENT,
  registerGlobalMagicBoxReveal,
  requestMagicBoxFocus,
} from "@/features/court/magic-box-entry";
import { useLists } from "@/features/lists/use-lists";
import { useBuckets } from "@/features/buckets/use-buckets";
import { useConversation } from "@/features/hub/use-conversations";

/** Route → Magic Box destination. List/team detail scopes to that list; bucket detail links new Things into that bucket. */
function parseMagicBoxRoute(pathname: string): { listId?: string; bucketId?: string; kind: "list" | "team" | "bucket" | "court" } {
  const list = pathname.match(/^\/lists\/([^/?#]+)/);
  if (list?.[1]) return { listId: decodeURIComponent(list[1]), kind: "list" };
  const team = pathname.match(/^\/team\/([^/?#]+)/);
  if (team?.[1]) return { listId: decodeURIComponent(team[1]), kind: "team" };
  const bucket = pathname.match(/^\/buckets\/([^/?#]+)/);
  if (bucket?.[1]) return { bucketId: decodeURIComponent(bucket[1]), kind: "bucket" };
  return { kind: "court" };
}

/**
 * App-wide Magic Box for screens that do not already dock one (Lists index, Nudges, Me, Team, Bucket detail, List chat, …).
 * Cmd+K and "Add to Magic Box" reveal it in place; #list /bucket @people still retarget outside the current screen.
 */
export function GlobalMagicBoxHost() {
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const returnTo = useRef<HTMLElement | null>(null);
  const focusFrame = useRef<number | null>(null);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const route = useMemo(() => parseMagicBoxRoute(pathname), [pathname]);
  const { lists } = useLists();
  const { buckets } = useBuckets();
  const { conversation } = useConversation(route.kind === "team" ? route.listId : undefined);

  const listName = useMemo(() => {
    if (!route.listId) return undefined;
    if (route.kind === "team") return conversation?.title;
    return lists.find((l) => l.id === route.listId)?.name;
  }, [route.listId, route.kind, conversation?.title, lists]);

  const bucketName = useMemo(() => {
    if (!route.bucketId) return undefined;
    return buckets.find((b) => b.id === route.bucketId)?.name;
  }, [route.bucketId, buckets]);

  const heading = listName
    ? `Create a Thing in ${listName}`
    : bucketName
      ? `Create a Thing for ${bucketName}`
      : "Create a Thing";

  useEffect(() => () => {
    if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
  }, []);

  // Leaving the screen closes the overlay so a half-open composer does not keep an old destination after navigation.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const reveal = () => {
    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      !document.activeElement.closest("[data-global-magic-box]")
    ) {
      returnTo.current = document.activeElement;
    }
    if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
    flushSync(() => {
      setEverOpened(true);
      setOpen(true);
    });
    requestMagicBoxFocus();
    // A composer that stayed mounted while hidden did not drain the reference queue; ask again now that it is visible.
    window.dispatchEvent(new Event(MAGIC_BOX_REFERENCES_EVENT));
    window.dispatchEvent(new Event(COEY_ASK_EVENT));
    let attempts = 0;
    const focusWhenReady = () => {
      focusFrame.current = null;
      requestMagicBoxFocus();
      const dock = document.querySelector("[data-global-magic-box]");
      if ((dock && dock.contains(document.activeElement)) || (attempts += 1) >= 20) return;
      focusFrame.current = requestAnimationFrame(focusWhenReady);
    };
    focusFrame.current = requestAnimationFrame(focusWhenReady);
    return true;
  };
  const revealRef = useRef(reveal);
  revealRef.current = reveal;

  useEffect(() => registerGlobalMagicBoxReveal(() => revealRef.current()), []);

  const close = () => {
    if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
    focusFrame.current = null;
    setOpen(false);
    const target = returnTo.current;
    returnTo.current = null;
    if (target && document.contains(target)) {
      focusFrame.current = requestAnimationFrame(() => {
        focusFrame.current = null;
        target.focus({ preventScroll: true });
      });
    }
  };

  if ((!open && !everOpened) || typeof document === "undefined") return null;

  return createPortal(
    <section
      aria-label={heading}
      data-global-magic-box
      hidden={!open}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.stopPropagation();
          close();
        }
      }}
      className="fixed bottom-[max(12px,env(safe-area-inset-bottom))] left-1/2 z-[45] w-[min(704px,calc(100%-32px))] -translate-x-1/2 rounded-2xl border border-border bg-background px-3 pb-3 pt-2 text-foreground shadow-[0_8px_32px_oklch(0.2_0.06_270_/_0.12)] md:bottom-5"
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="truncate text-[13px] font-semibold">{heading}</h3>
        <button
          type="button"
          onClick={close}
          aria-label="Close Magic Box"
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <MagicBox
        key={`${route.kind}:${route.listId ?? ""}:${route.bucketId ?? ""}`}
        listId={route.listId}
        listName={listName}
        bucketId={route.bucketId}
        desktop
        // Only while open: a hidden dock keeps the backdrop inside its hidden section, so it can
        // never dim or block the page.
        floatingHost={open}
      />
    </section>,
    document.body,
  );
}
