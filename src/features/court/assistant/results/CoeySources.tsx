import type { SourcesBlock } from "@/domain/coey/presentation";

/** Public web pages the answer cites ([1], [2]). Links come from server code; the visual design is not settled. */
export function CoeySources({ block }: { block: SourcesBlock }) {
  return (
    <section aria-label="Sources" className="border-t border-slate-100 pt-2">
      <h4 className="text-xs font-medium text-slate-500">Sources</h4>
      <ol className="mt-1 space-y-1">
        {block.items.map((item) => (
          <li key={`${item.n}-${item.url}`} className="flex gap-1.5 text-xs leading-snug">
            <span className="shrink-0 tabular-nums text-slate-400">{item.n}.</span>
            <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 text-slate-700 underline-offset-2 hover:underline">
              <span className="line-clamp-2">{item.title}</span>
              <span className="block truncate text-slate-400">{item.site}</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
