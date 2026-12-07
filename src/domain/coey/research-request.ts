/** Explicit research requests open a discussion; they are not permission to create a task. */
export function isResearchRequest(text: string): boolean {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/^(?:please\s+|can you\s+|could you\s+)/, "");
  if (/^(?:create (?:a )?(?:task|thing)|remind me|assign|ask\s+\S+\s+to|tell\s+\S+\s+to|@)/.test(q))
    return false;
  if (referenceImageQuery(text)) return true;
  return /^(?:find|search(?: for)?|look up|check|compare|show(?: me)?|get)\b.{0,90}\b(?:flights?|airfares?|flight tickets?|departure times?|photos?|reference images?|pictures?)\b/.test(
    q,
  );
}
/** Only an explicit public-photo request triggers an external lookup automatically. */
export function referenceImageQuery(text: string): string | null {
  if (/\b(my|attached|uploaded|private|tasks?|things?|buckets?|lists?|court|pending|overdue|caught|sorted|waiting|snoozed|now|next|later|flights?|fares?|tickets?|weather|prices?)\b/i.test(text)) return null;
  const q = text.trim().replace(/^(?:please\s+|can you\s+|could you\s+)/i, "");
  const match = q.match(
    /^(?:show(?: me)?|find|get|search for)\s+(?:some\s+)?(?:reference\s+)?(?:photos?|pictures?|images?)\s+(?:of|for|about)\s+(.+?)[?.!]*$/i,
  );
  if (match?.[1]) return match[1].trim().slice(0,160);
  const visual=q.match(/^show me\s+([\p{L}][\p{L}\p{N} ,'-]{1,120})[?.!]*$/iu);
  return visual?.[1]?.trim() || null;
}

export function isImageOnlyRequest(text:string):boolean {
 return Boolean(referenceImageQuery(text)) && /\b(?:photos?|pictures?|images?)\b/i.test(text);
}
