import type { ExplainBlock } from "@/domain/coey/presentation";

/** A short explanation: one sentence and a few points. Plain text only; the visual design is not settled. */
export function CoeyExplain({ block }: { block: ExplainBlock }) {
  return (
    <section aria-label="Explanation" className="space-y-2 text-sm leading-relaxed text-slate-700">
      <p className="text-slate-900">{block.answer}</p>
      {block.points.length ? (
        <ul className="list-disc space-y-1 pl-5">
          {block.points.map((point, i) => (
            <li key={i}>{point}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
