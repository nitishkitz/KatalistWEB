import { ArrowDown, RotateCcw } from "lucide-react";
import type { DiagramBlock } from "@/domain/coey/presentation";

/**
 * Steps as simple boxes joined by arrows. Every string is rendered as text, never HTML or SVG.
 * Plain on purpose: the diagram's visual design is not settled.
 */
export function CoeyDiagram({ block }: { block: DiagramBlock }) {
  return (
    <section aria-label={block.title || "Steps"} className="space-y-2">
      {block.title ? <p className="text-[13.5px] font-semibold text-slate-900">{block.title}</p> : null}
      <ol className="space-y-1">
        {block.nodes.map((node, i) => (
          <li key={i} className="flex flex-col items-start">
            <div className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-800">
              <span className="mr-1.5 text-xs text-slate-500">{i + 1}.</span>
              {node.label}
              {node.detail ? <span className="block text-xs text-slate-500">{node.detail}</span> : null}
            </div>
            {i < block.nodes.length - 1 ? <ArrowDown size={14} className="ml-4 mt-1 text-slate-400" aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>
      {block.kind === "cycle" ? (
        <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
          <RotateCcw size={12} aria-hidden="true" /> Then back to step 1.
        </p>
      ) : null}
      {block.loop_note ? <p className="text-xs text-slate-500">{block.loop_note}</p> : null}
    </section>
  );
}
