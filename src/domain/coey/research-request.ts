const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Signs that the line hands work to someone or sets it up as a Thing, so it must stay a
 * Toss even if it also mentions flights or photos ("Check flights for the Pune visit with
 * @Rohit by Friday"). Checked anywhere in the line, not only at the start.
 */
const DELEGATION_CUE =
  /(?:^|\s)@\S|\b(?:assign(?:ed)?|delegate|ask\s+\S+\s+to|tell\s+\S+\s+to|remind\s+(?:me|\S+)\s+to|create (?:a )?(?:task|thing))\b|\bby\s+(?:today|tonight|tomorrow|eod|eow|end of (?:day|week)|next week|this week|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|\d{1,2}(?::\d{2})?\s*(?:am|pm)?|\d{1,2}(?:st|nd|rd|th)?)\b/;

/** True when one of the known people (first name or full name) appears as a whole word. */
function namesKnownPerson(text: string, knownNames: readonly string[]): boolean {
  for (const raw of knownNames) {
    const full = raw.trim().toLowerCase();
    if (!full) continue;
    for (const name of new Set([full, full.split(/\s+/)[0]!])) {
      if (name.length < 2) continue;
      if (new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp(name)}(?:'s|’s)?(?![\\p{L}\\p{N}])`, "u").test(text)) return true;
    }
  }
  return false;
}

/**
 * Explicit research requests open a discussion; they are not permission to create a task.
 * `knownNames` are the people the composer can toss to: naming one of them means the line
 * is work for that person, not a question for Coey.
 */
export function isResearchRequest(text: string, knownNames: readonly string[] = []): boolean {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/^(?:please\s+|can you\s+|could you\s+)/, "");
  if (DELEGATION_CUE.test(q) || namesKnownPerson(q, knownNames)) return false;
  if (referenceImageQuery(text)) return true;
  return /^(?:find|search(?: for)?|look up|check|compare|show(?: me)?|get)\b.{0,90}\b(?:flights?|airfares?|flight tickets?|departure times?|photos?|reference images?|pictures?)\b/.test(
    q,
  );
}

/**
 * Only an explicit public-photo request ("show me photos of Kyoto") triggers an external
 * lookup automatically. Free text such as "show me Ramesh salary slip" never leaves the app.
 */
const PRIVATE_OR_LIVE_WORDING =
  /\b(my|attached|uploaded|private|tasks?|things?|buckets?|lists?|court|pending|overdue|caught|sorted|waiting|snoozed|now|next|later|flights?|fares?|tickets?|weather|prices?)\b/i;

/** Wording about the person's own Katalist data, attachments or live prices: never searched publicly. */
export function hasPrivateOrLiveWording(text: string): boolean {
  return PRIVATE_OR_LIVE_WORDING.test(text);
}

export function referenceImageQuery(text: string): string | null {
  if (hasPrivateOrLiveWording(text)) return null;
  const q = text.trim().replace(/^(?:please\s+|can you\s+|could you\s+)/i, "");
  const match = q.match(
    /^(?:show(?: me)?|find|get|search for)\s+(?:some\s+)?(?:reference\s+)?(?:photos?|pictures?|images?)\s+(?:of|for|about)\s+(.+?)[?.!]*$/i,
  );
  return match?.[1] ? match[1].trim().slice(0, 160) : null;
}

export function isImageOnlyRequest(text: string): boolean {
  return Boolean(referenceImageQuery(text)) && /\b(?:photos?|pictures?|images?)\b/i.test(text);
}
