import { referenceImageQuery } from "@/domain/coey/research-request";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Search } from "lucide-react";
import { authedFetch } from "@/lib/authed-fetch";
import type { ReferenceImage } from "../../../../server/lib/coey/reference-images";
export function ReferenceImages({
  question,
  initialImages,
  reason,
}: {
  question: string;
  initialImages?: ReferenceImage[];
  /** Why these images are shown, in fixed words from the server. */
  reason?: string;
}) {
  const [open, setOpen] = useState(Boolean(initialImages?.length)),
    [query, setQuery] = useState(""),
    [images, setImages] = useState<ReferenceImage[]>(initialImages ?? []),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [searched, setSearched] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const search = useCallback(async (topic: string) => {
    if (!topic.trim()) return;
    active.current?.abort();
    const abort = new AbortController();
    active.current = abort;
    setBusy(true);
    setError(null);
    setImages([]);
    try {
      const r = await authedFetch("/api/coey/reference-images", {
        method: "POST",
        signal: abort.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: topic.trim() }),
      });
      if (!r.ok) throw new Error("Reference images are unavailable right now.");
      const data = await r.json();
      if (!abort.signal.aborted) {
        setImages(data.images ?? []);
        setSearched(true);
      }
    } catch (e) {
      if (!abort.signal.aborted)
        setError(e instanceof Error ? e.message : "Images could not be loaded.");
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }, []);
  const autoQuery = initialImages?.length ? question : referenceImageQuery(question);
  useEffect(() => {
    if (initialImages?.length) {
      setImages(initialImages);
      setOpen(true);
      return;
    }
    if (autoQuery) {
      setOpen(true);
      setQuery(autoQuery);
      void search(autoQuery);
    }
  }, [autoQuery, search, initialImages]);
  return (
    <section className="mt-3 border-t border-slate-100 pt-2" aria-label="Reference images">
      {!autoQuery && (
        <button
          type="button"
          className="coey-text-action"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            if (!query)
              setQuery(
                question
                  .replace(/^(?:can you |please |show me |what is |tell me about )/i, "")
                  .replace(/[?]/g, "")
                  .slice(0, 160),
              );
          }}
        >
          <ImageIcon size={14} /> Images
        </button>
      )}
      {open && (
        <div className="mt-2">
          {autoQuery && busy && (
            <p role="status" className="text-xs text-slate-400">
              Finding images…
            </p>
          )}
          {(!autoQuery || error || (searched && !images.length)) && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void search(query);
              }}
            >
              <input
                aria-label="Public image topic"
                placeholder="Search images"
                className="min-w-0 flex-1 rounded-md border px-2 py-1.5 text-xs"
                value={query}
                maxLength={160}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                type="submit"
                disabled={busy || !query.trim()}
                className="coey-text-action px-2"
              >
                <Search size={13} />
                {busy ? "Searching…" : "Search"}
              </button>
            </form>
          )}
          {error && (
            <p className="mt-2 text-xs text-amber-800" role="alert">
              {error}
            </p>
          )}
          {searched && !busy && !images.length && !error && (
            <p className="mt-2 text-xs text-slate-500">
              No attributed images found. Try a broader topic.
            </p>
          )}
          {reason && images.length > 0 && <p className="mt-2 text-xs text-slate-500">{reason}</p>}
          <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
            {images.map((image) => (
              <figure
                key={image.id}
                className="w-36 shrink-0 overflow-hidden rounded-md border border-slate-100"
              >
                <a
                  href={image.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block bg-slate-50"
                  title={`${image.artist} · ${image.license} · Open original`}
                  aria-label={`${image.title}. ${image.artist}, ${image.license}. Open original`}
                >
                  <img
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    src={image.thumbnailUrl}
                    alt={image.title}
                    className="h-24 w-full object-contain"
                  />
                </a>
              </figure>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
