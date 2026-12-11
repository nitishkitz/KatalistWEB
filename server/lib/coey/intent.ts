import { reversedDateRange } from "../../../src/domain/coey/date-range";
export { conversationHistory } from "../../../src/domain/coey/conversation-history";
/** Only short task-filter continuations need the old search retried; a complete new question decides its own tools. */
export function needsFreshTaskLookup(question: string): boolean {
  const q = question.trim().toLowerCase();
  if (
    /\b(forget|cancel|stop|explain|instead.*explain|thought|draft|image|flight|weather|recipe|interest)\b/.test(
      q,
    )
  )
    return false;
  return /^(only\s+(overdue|pending|sorted|caught|uncaught)|and\s+[\p{L} .'-]+\??$|what about\s+[\p{L} .'-]+\??$|this week instead|last week instead|show (only|more)|in (now|next|later)\??$)/u.test(
    q,
  );
}
/** Deterministic capability boundary: never let general model knowledge pretend to be live research or vision. */
export function unsupportedCapabilityAnswer(question: string, opts: { webSearch?: boolean } = {}): string | null {
  const q = question.toLowerCase();
  const range = reversedDateRange(question);
  if (range && /\b(flights?|tickets?|fares?)\b/i.test(question)) return `${range.phrase} goes backwards. What start and end dates did you mean? I can keep the flight-research thought as a draft while you confirm.`;
  if (
    /\b(my things?|attached to|in my court|task|existing booking|my booking|uploaded receipt)\b/.test(
      q,
    )
  )
    return null;
  if (/\b(generate|create|draw|make)\b.{0,35}\b(image|picture|photo|map)\b/.test(q))
    return "Image generation is not connected here. I can help describe the visual you need and prepare an editable thought, but I cannot produce or attach an image.";
  if (
    /\b(flights?|airfares?|live (prices?|tickets?|availability)|book (a |me )?(flight|ticket)|bus tickets?|train tickets?)\b/.test(
      q,
    )
  )
    return "I cannot verify live fares, departure options or seat availability here because a booking-data provider is not connected. Tell me the route, date and budget and I can help prepare a booking thought for someone to review. No ticket has been booked.";
  // With web search connected the agent searches instead (and says so plainly if the web cannot be reached).
  if (
    !opts.webSearch &&
    /\b(search|browse|look up|find).{0,20}\b(web|internet|online)\b|\b(live weather|current stock price|latest news)\b/.test(
      q,
    )
  )
    return "Live web research is not connected here. I can discuss the topic from general knowledge or help shape a thought, but I cannot verify current information or provide checked search results.";
  return null;
}
