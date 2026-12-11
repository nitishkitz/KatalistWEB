/**
 * "Make a list…", "create a bucket for…", "set up a new list". The verb must come before the noun
 * so "add to my list" or "what is in the bucket" stay a Toss or a question. "Make a list of vendors"
 * is work to do, not a Katalist List, so it stays a Toss.
 */
const SETUP =
  /^(?:please\s+|pls\s+|can you\s+|coey,?\s+)?(?:make|create|set\s*up|start|open|new)\b[^.?!]{0,30}?\b(?:list|bucket)\b(?!\s+of\b)/i;

export function isSetupRequest(text: string): boolean {
  return SETUP.test(text.trim());
}
