/**
 * Coey's reusable result format (docs/design/coey-results-implementation-plan.md).
 * The server decides every fact here — records, counts, states and whether an
 * action is available and why. Coey (the model) only writes the heading and
 * the short explanation. The client renders blocks; it never infers state.
 */

export type RecordActionKind = "catch" | "mark_sorted" | "nudge" | "bring_back" | "open";

export type RecordAction = {
  kind: RecordActionKind;
  status: "available" | "unavailable";
  /** Why it is unavailable, in plain words. Never a guessed time. */
  reason?: string;
};

export type CoeyRecord = {
  id: string;
  title: string;
  /** Who sent it ("You" for the viewer). */
  from: string;
  /** Who holds it now ("You" for the viewer). */
  holder: string;
  relation: "in_your_court" | "you_sent" | "shared";
  lifecycle: "waiting_for_catch" | "in_progress" | "sorted";
  /** The viewer's lane, for Things in their court. */
  lane: "now" | "next" | "later" | null;
  due_at: string | null;
  promise_at: string | null;
  /** Hidden from the viewer's Court until then. */
  snoozed_until: string | null;
  /** Sender-side follow-up, in words, for Things the viewer sent. */
  follow_up: string | null;
  file_count: number;
  actions: RecordAction[];
};

export type RecordGroup = { key: string; title: string; total: number; records: CoeyRecord[] };

/** A history line or a comment. `text` from people is plain text, never markup. */
export type ResultEntry = { at: string; by: string; text: string; thing_id: string; thing_title: string };

/** An exact calculation (e.g. a loan EMI) shown as a card; figures come from server code, never the model. */
export type CalculationBlock = {
  type: "calculation";
  title: string;
  headline: { label: string; value: string };
  /** Principal versus interest, drawn as a split bar. */
  split?: { principal: number; interest: number; principal_label: string; interest_label: string };
  stats: Array<{ label: string; value: string }>;
  formula: string;
  steps: string[];
  note?: string;
};

/** A short explanation ("how / why / what is"). Text only; the server builds `fallback_markdown`. */
export type ExplainBlock = {
  type: "explain";
  /** One-sentence answer, 1..240 characters. */
  answer: string;
  /** 0..5 supporting points, each 1..160 characters. */
  points: string[];
  source: "katalist_rules" | "your_things" | "general";
  /** Server-built: the answer, then a bullet list of the points. */
  fallback_markdown: string;
};

/** A process drawn as steps: flow and timeline are linear; in a cycle the last step returns to the first. */
export type DiagramBlock = {
  type: "diagram";
  kind: "flow" | "cycle" | "timeline";
  /** 0..60 characters. */
  title: string;
  /** 2..8 nodes; label 1..40, detail 0..60 characters. */
  nodes: Array<{ label: string; detail?: string }>;
  /** 0..80 characters, e.g. "If it waits too long, you can nudge". */
  loop_note?: string;
  /** Server-built numbered list: "1. label — detail". */
  fallback_markdown: string;
};

/** Public web pages Coey read for this answer, numbered as the answer cites them ([1], [2]). Links are http(s) only. */
export type SourcesBlock = {
  type: "sources";
  items: Array<{ n: number; title: string; url: string; site: string }>;
  /** Server-built numbered link list, for clients that do not draw this block. */
  fallback_markdown: string;
};

export const SOURCES_LIMITS = { items: 6, title: 160, site: 120, url: 2000 } as const;

export const EXPLAIN_LIMITS = { answer: 240, points: 5, point: 160 } as const;
export const DIAGRAM_LIMITS = { title: 60, minNodes: 2, maxNodes: 8, label: 40, detail: 60, loopNote: 80 } as const;
export const EXPLAIN_SOURCES = ["katalist_rules", "your_things", "general"] as const;
export const DIAGRAM_KINDS = ["flow", "cycle", "timeline"] as const;

export type ResultBlock =
  | CalculationBlock
  | ExplainBlock
  | DiagramBlock
  | SourcesBlock
  | { type: "counts"; items: Array<{ label: string; count: number }> }
  | { type: "thing_list"; groups: RecordGroup[] }
  | { type: "thing_detail"; record: CoeyRecord; notes: string | null; files: string[]; history: ResultEntry[]; comments: ResultEntry[]; nudged_at: string[] }
  | { type: "timeline"; title: string; entries: ResultEntry[] }
  | { type: "comments"; title: string; entries: ResultEntry[] }
  | { type: "text"; markdown: string }
  | { type: "notice"; tone: "info" | "warning"; text: string };

export type CoeyPresentation = {
  version: 1;
  /** What the shown results cover, as plain chips ("Waiting for Catch", "With Bharat"). */
  scope: { mode: "work" | "home"; label: string; filters?: string[] };
  summary: { heading: string; description?: string };
  blocks: ResultBlock[];
  completeness: { status: "complete" | "partial"; matched_total: number; displayed: number };
};

const isStr = (v: unknown): v is string => typeof v === "string";
const isRecord = (r: unknown): r is CoeyRecord => {
  const x = r as CoeyRecord;
  return Boolean(x) && isStr(x.id) && isStr(x.title) && isStr(x.from) && isStr(x.holder) && Array.isArray(x.actions)
    && ["waiting_for_catch", "in_progress", "sorted"].includes(x.lifecycle);
};

/**
 * Forward compatibility: a block type this client does not know may carry its own
 * plain-text `fallback_markdown`, shown in its place. Older clients (notably installed
 * mobile builds) then keep the rest of the structured answer. A block without one still
 * makes the whole presentation fall back to the plain answer. Mirrored in the Flutter
 * parser (`coey_answer.dart`).
 */
export function blockFallbackMarkdown(block: unknown): string | null {
  const fallback = (block as { fallback_markdown?: unknown } | null)?.fallback_markdown;
  return typeof fallback === "string" && fallback.trim() ? fallback : null;
}

const within = (v: unknown, min: number, max: number): v is string => isStr(v) && v.trim().length >= min && v.length <= max && !/[\r\n]/.test(v);

/** Strict bounds for an explain block; an oversize or malformed one rejects the presentation. */
export function validExplain(b: unknown): b is ExplainBlock {
  const x = b as ExplainBlock;
  return Boolean(x) && x.type === "explain"
    && within(x.answer, 1, EXPLAIN_LIMITS.answer)
    && Array.isArray(x.points) && x.points.length <= EXPLAIN_LIMITS.points && x.points.every((p) => within(p, 1, EXPLAIN_LIMITS.point))
    && (EXPLAIN_SOURCES as readonly string[]).includes(x.source)
    && Boolean(blockFallbackMarkdown(x));
}

/** Strict bounds for a diagram block: a known kind, 2..8 nodes, short labels. */
export function validDiagram(b: unknown): b is DiagramBlock {
  const x = b as DiagramBlock;
  return Boolean(x) && x.type === "diagram"
    && (DIAGRAM_KINDS as readonly string[]).includes(x.kind)
    && within(x.title, 0, DIAGRAM_LIMITS.title)
    && Array.isArray(x.nodes) && x.nodes.length >= DIAGRAM_LIMITS.minNodes && x.nodes.length <= DIAGRAM_LIMITS.maxNodes
    && x.nodes.every((n) => Boolean(n) && within(n.label, 1, DIAGRAM_LIMITS.label) && (n.detail === undefined || within(n.detail, 0, DIAGRAM_LIMITS.detail)))
    && (x.loop_note === undefined || within(x.loop_note, 0, DIAGRAM_LIMITS.loopNote))
    && Boolean(blockFallbackMarkdown(x));
}

const httpLink = (v: unknown): v is string => {
  if (!isStr(v) || v.length > SOURCES_LIMITS.url) return false;
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password;
  } catch {
    return false;
  }
};

/** Strict bounds for a sources block: 1..6 numbered http(s) links with short titles. */
export function validSources(b: unknown): b is SourcesBlock {
  const x = b as SourcesBlock;
  return Boolean(x) && x.type === "sources"
    && Array.isArray(x.items) && x.items.length >= 1 && x.items.length <= SOURCES_LIMITS.items
    && x.items.every((i) => Boolean(i) && Number.isInteger(i.n) && i.n >= 1 && i.n <= 12 && within(i.title, 1, SOURCES_LIMITS.title) && within(i.site, 1, SOURCES_LIMITS.site) && httpLink(i.url))
    && Boolean(blockFallbackMarkdown(x));
}

/** Markdown link text and targets cannot break out of the fallback list. */
const linkText = (v: string) => v.replace(/[[\]]/g, " ").replace(/\s+/g, " ").trim();
const linkTarget = (v: string) => v.replace(/[()<>\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

/**
 * The sources the answer cites ([n]); when it cites none, all of them. Built from search
 * results by server code, never from model text.
 */
export function buildSourcesBlock(results: Array<{ n: number; title: string; url: string; site: string }>, answer: string): SourcesBlock | null {
  const valid = results.filter((r) => httpLink(r.url) && plainLine(r.title)).slice(0, 12);
  const cited = new Set([...answer.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])));
  const chosen = (valid.some((r) => cited.has(r.n)) ? valid.filter((r) => cited.has(r.n)) : valid).slice(0, SOURCES_LIMITS.items);
  if (!chosen.length) return null;
  const items = chosen.map((r) => ({ n: r.n, title: plainLine(r.title).slice(0, SOURCES_LIMITS.title), url: r.url, site: plainLine(r.site).slice(0, SOURCES_LIMITS.site) || new URL(r.url).hostname }));
  const fallback_markdown = ["Sources", "", ...items.map((i) => `${i.n}. [${linkText(i.title)}](${linkTarget(i.url)}) — ${linkText(i.site)}`)].join("\n");
  return { type: "sources", items, fallback_markdown };
}

/**
 * Model text made safe as one plain line: control characters and line breaks become spaces
 * (so a label cannot start a list or heading in the fallback), and Markdown link syntax is
 * broken up. Angle brackets and words such as "javascript:" stay as literal text; every
 * renderer shows these strings as text, never as HTML or SVG.
 */
export function plainLine(v: unknown): string {
  // eslint-disable-next-line no-control-regex
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").replace(/\]\s*\(/g, "] (").trim() : "";
}

export type BuildResult<T> = { ok: true; block: T } | { ok: false; error: string };

/** Turns the model's proposed explanation (tool arguments) into a block, or says what is out of bounds. */
export function buildExplainBlock(input: unknown): BuildResult<ExplainBlock> {
  const x = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const answer = plainLine(x.answer);
  if (!answer || answer.length > EXPLAIN_LIMITS.answer) return { ok: false, error: `answer must be 1 to ${EXPLAIN_LIMITS.answer} characters` };
  if (x.points !== undefined && x.points !== null && !Array.isArray(x.points)) return { ok: false, error: "points must be a list" };
  const points = (Array.isArray(x.points) ? x.points : []).map(plainLine).filter(Boolean);
  if (points.length > EXPLAIN_LIMITS.points) return { ok: false, error: `use at most ${EXPLAIN_LIMITS.points} points` };
  if (points.some((p) => p.length > EXPLAIN_LIMITS.point)) return { ok: false, error: `each point must be up to ${EXPLAIN_LIMITS.point} characters` };
  const source = (EXPLAIN_SOURCES as readonly unknown[]).includes(x.source) ? (x.source as ExplainBlock["source"]) : null;
  if (!source) return { ok: false, error: `source must be one of ${EXPLAIN_SOURCES.join(", ")}` };
  const fallback_markdown = [answer, ...(points.length ? ["", ...points.map((p) => `- ${p}`)] : [])].join("\n");
  return { ok: true, block: { type: "explain", answer, points, source, fallback_markdown } };
}

/** Turns the model's proposed diagram (tool arguments) into a block, or says what is out of bounds. */
export function buildDiagramBlock(input: unknown): BuildResult<DiagramBlock> {
  const x = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const kind = (DIAGRAM_KINDS as readonly unknown[]).includes(x.kind) ? (x.kind as DiagramBlock["kind"]) : null;
  if (!kind) return { ok: false, error: `kind must be one of ${DIAGRAM_KINDS.join(", ")}` };
  const title = plainLine(x.title);
  if (title.length > DIAGRAM_LIMITS.title) return { ok: false, error: `title must be up to ${DIAGRAM_LIMITS.title} characters` };
  if (!Array.isArray(x.nodes)) return { ok: false, error: "nodes must be a list" };
  const nodes: DiagramBlock["nodes"] = [];
  for (const raw of x.nodes) {
    const n = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const label = plainLine(n.label), detail = plainLine(n.detail);
    if (!label || label.length > DIAGRAM_LIMITS.label) return { ok: false, error: `each node label must be 1 to ${DIAGRAM_LIMITS.label} characters` };
    if (detail.length > DIAGRAM_LIMITS.detail) return { ok: false, error: `each node detail must be up to ${DIAGRAM_LIMITS.detail} characters` };
    nodes.push(detail ? { label, detail } : { label });
  }
  if (nodes.length < DIAGRAM_LIMITS.minNodes || nodes.length > DIAGRAM_LIMITS.maxNodes) return { ok: false, error: `use ${DIAGRAM_LIMITS.minNodes} to ${DIAGRAM_LIMITS.maxNodes} nodes` };
  const loopNote = plainLine(x.loop_note);
  if (loopNote.length > DIAGRAM_LIMITS.loopNote) return { ok: false, error: `loop_note must be up to ${DIAGRAM_LIMITS.loopNote} characters` };
  const lines = nodes.map((n, i) => `${i + 1}. ${n.label}${n.detail ? ` — ${n.detail}` : ""}`);
  const fallback_markdown = [...(title ? [title, ""] : []), ...lines, ...(kind === "cycle" ? ["", "Then back to step 1."] : []), ...(loopNote ? ["", loopNote] : [])].join("\n");
  return { ok: true, block: { type: "diagram", kind, title, nodes, ...(loopNote ? { loop_note: loopNote } : {}), fallback_markdown } };
}

/** Runtime check before rendering: a malformed presentation falls back to the plain answer. */
export function validPresentation(p: unknown): p is CoeyPresentation {
  const x = p as CoeyPresentation;
  if (!x || x.version !== 1 || !x.summary || !isStr(x.summary.heading) || !Array.isArray(x.blocks)) return false;
  const ids = new Set<string>();
  for (const b of x.blocks) {
    if (b.type === "thing_list") {
      if (!Array.isArray(b.groups)) return false;
      for (const g of b.groups) {
        if (!isStr(g.title) || !Array.isArray(g.records)) return false;
        for (const r of g.records) {
          if (!isRecord(r) || ids.has(r.id)) return false;
          ids.add(r.id);
        }
      }
    } else if (b.type === "counts") {
      if (!Array.isArray(b.items)) return false;
    } else if (b.type === "thing_detail") {
      if (!isRecord(b.record) || !Array.isArray(b.history) || !Array.isArray(b.comments) || !Array.isArray(b.files)) return false;
    } else if (b.type === "timeline" || b.type === "comments") {
      if (!Array.isArray(b.entries) || !b.entries.every((e) => isStr(e.at) && isStr(e.text) && isStr(e.thing_id))) return false;
    } else if (b.type === "text") {
      if (!isStr(b.markdown)) return false;
    } else if (b.type === "calculation") {
      if (!b.headline || !isStr(b.headline.value) || !Array.isArray(b.stats) || !Array.isArray(b.steps)) return false;
    } else if (b.type === "explain") {
      if (!validExplain(b)) return false;
    } else if (b.type === "diagram") {
      if (!validDiagram(b)) return false;
    } else if (b.type === "sources") {
      if (!validSources(b)) return false;
    } else if (b.type !== "notice" && !blockFallbackMarkdown(b)) return false;
  }
  return true;
}
