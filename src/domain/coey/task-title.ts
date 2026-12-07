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

export function titleFor(draft: DraftThing): string {
  const typed = draft.textRaw.replace(MENTION_TOKEN, "$1").replace(/\s+/g, " ").trim();
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const typedWords = new Set(words(draft.textRaw));
  const action = draft.action.trim();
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
