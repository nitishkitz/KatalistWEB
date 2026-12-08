import type { DraftThing } from "./model";
const MENTION_TOKEN = /(^|\s)[@#/][^\s@#/]+/g;

/** Remove only scheduling/assignment phrases that have already been resolved separately. */
function taskContext(draft: DraftThing, text: string): string {
  if (draft.captureScope === "split") return text;
  let out = text;
  const phrases = [
    draft.actionTime?.phrase,
    draft.eventTime?.phrase,
    draft.pacePhrase,
    draft.recurrence?.phrase,
    ...draft.participants
      .filter((p) => p.role === "doer" && p.status === "resolved")
      .map((p) => p.mention),
  ];
  for (const phrase of phrases) {
    if (!phrase?.trim()) continue;
    const needle = phrase.trim().toLocaleLowerCase();
    let start = out.toLocaleLowerCase().indexOf(needle);
    while (start >= 0) {
      const end = start + needle.length;
      const insideWord =
        (start > 0 && /[\p{L}\p{N}\p{M}]/u.test(out[start - 1]!)) ||
        (end < out.length && /[\p{L}\p{N}\p{M}]/u.test(out[end]!));
      if (!insideWord) out = out.slice(0, start) + " " + out.slice(end);
      start = out.toLocaleLowerCase().indexOf(needle, start + 1);
    }
  }
  return out
    .replace(/\s+/g, " ")
    .replace(/\b(?:by|at|on|before|after|for|in|to)\s*$/i, "")
    .trim();
}
export function capitaliseTaskTitle(title: string): string {
  if (!title || /^(?:https?:\/\/|www\.)/i.test(title)) return title;
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/**
 * The card title is the action in the user's own words. If the model's action
 * does not come from the typed text, the typed text (without @#/ tokens) is used.
 */
function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row[j]!;
      row[j] = next;
    }
  }
  return row[b.length]!;
}

/** Removes "#Home Reno Tasks" and "/Q3 Budget" whole when the name is a known List or Bucket. */
export function withoutTags(text: string, tags: string[] = []): string {
  let out = text;
  for (const name of [...tags].sort((a, b) => b.length - a.length)) {
    if (!name.trim()) continue;
    const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(^|\\s)[#/]${escaped}(?![\\p{L}\\p{N}])`, "giu"), "$1");
  }
  return out;
}

/** The doer's name never leads the title ("Priya, send the deck" → "send the deck"). */
function withoutLeadingDoer(action: string, draft: DraftThing): string {
  let out = action;
  for (const p of draft.participants) {
    if (p.role !== "doer" || (p.status !== "resolved" && p.status !== "not_connected")) continue;
    const names = [p.mention, p.name, p.name?.split(" ")[0]].filter((n): n is string => Boolean(n?.trim()));
    for (const n of names.sort((a, b) => b.length - a.length)) {
      const escaped = n.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s._]+");
      const next = out.replace(new RegExp(`^\\s*@?${escaped}(?![\\p{L}\\p{N}])\\s*[,:\\-–]?\\s*`, "iu"), "");
      if (next !== out && next.trim()) { out = next; break; }
    }
  }
  return out;
}

export function titleFor(draft: DraftThing): string {
  const typed = withoutTags(draft.textRaw, draft.tags).replace(MENTION_TOKEN, "$1").replace(/\s+/g, " ").trim();
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const typedWords = new Set(words(draft.textRaw));
  const action = withoutLeadingDoer(draft.action.trim(), draft);
  const actionWords = words(action);
  // A word counts as typed when it is, or is a spelling fix of, a typed word ("doicter" → "doctor").
  const typedList = [...typedWords];
  const isTyped = (w: string) =>
    typedWords.has(w) ||
    (w.length >= 4 &&
      typedList.some(
        (t) => t[0] === w[0] && Math.abs(t.length - w.length) <= 2 && editDistance(t, w) <= 2,
      ));
  const grounded =
    actionWords.length > 0 && actionWords.filter(isTyped).length / actionWords.length >= 0.7;
  const context = taskContext(draft, typed);
  const actionNumbers = new Set(action.match(/\d+/g) ?? []);
  const lostNumbers = (context.match(/\d+/g) ?? []).some((n) => !actionNumbers.has(n));
  const ignored = new Set([
    "please",
    "can",
    "could",
    "you",
    "i",
    "need",
    "want",
    "to",
    "a",
    "an",
    "the",
    "me",
    "my",
    "it",
    "this",
    "that",
    "by",
    "at",
    "on",
    "for",
    "in",
    "of",
    "and",
    "with",
    "from",
    "remind",
    // "ask Priya to send the deck": the asking is the hand-off itself, not part of the task.
    "ask",
    "tell",
    "get",
    "kindly",
    "pls",
    "plz",
  ]);
  const missingContext = words(context)
    .filter((w) => !ignored.has(w))
    .some(
      (w) =>
        !actionWords.some(
          (a) =>
            a === w ||
            (w.length >= 4 &&
              a[0] === w[0] &&
              Math.abs(a.length - w.length) <= 2 &&
              editDistance(a, w) <= 2),
        ),
    );
  const complete = draft.captureScope === "split" || (!missingContext && !lostNumbers);
  return capitaliseTaskTitle(
    (grounded && complete ? action : context || typed || action).slice(0, 500),
  );
}
