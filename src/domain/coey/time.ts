/**
 * Resolves the closed time grammar (contract.ts) into instants, in code
 * (spec §4.4, non-negotiable rule 7). The model never supplies a timestamp.
 */
import {
  addDays,
  daysInMonth,
  lastWorkingDayOfMonth,
  lastWorkingDayOfQuarter,
  localParts,
  parseMinutes,
  weekdayOf,
  zonedInstant,
  type HolderCalendar,
  type Mode,
} from "./calendar";
import type { TimeExpr } from "./contract";

export type Precision = "date" | "time";

export type ResolvedTime =
  | {
      ok: true;
      /** Epoch ms. Date precision uses that day's window end (start for "before"). */
      at: number;
      date: string;
      minutes: number | null;
      precision: Precision;
      boundary: "at" | "by" | "before" | "after";
      phrase: string;
      /** A time with no date had already passed today, so it moved to tomorrow (§4.4). */
      rolledToTomorrow?: boolean;
    }
  | {
      ok: false;
      phrase: string;
      reason: "end_of_week" | "unknown_festival" | "malformed" | "empty";
    };

export const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/** Part-of-day words resolve to the window start (§4.4: "shaam" → 17:00). */
export const PART_OF_DAY: Record<string, number> = {
  morning: 9 * 60,
  afternoon: 14 * 60,
  evening: 17 * 60,
  night: 21 * 60,
};

/**
 * Festival dates (local). Maintained data, never guessed by the model. A
 * festival with no listed future date stays unresolved and Coey asks.
 */
export const FESTIVAL_DATES: Record<string, string[]> = {
  diwali: ["2026-11-08"],
  christmas: ["2026-12-25", "2027-12-25"],
};

function onOrAfter(today: string, weekday: number): string {
  return addDays(today, (weekday - weekdayOf(today) + 7) % 7);
}

type DayResult = { date: string } | { reason: "end_of_week" | "unknown_festival" | "malformed" };

function resolveDay(day: string, today: string, cal: HolderCalendar, offsetDays: number | null): DayResult {
  const [head, arg = ""] = day.split(":");
  switch (head) {
    case "today":
      return { date: today };
    case "yesterday":
      // Never a plan, but read so the "already passed" question can name it (V4.1).
      return { date: addDays(today, -1) };
    case "tomorrow":
      return { date: addDays(today, 1) };
    case "day_after_tomorrow":
      return { date: addDays(today, 2) };
    case "weekday": {
      const wd = WEEKDAY_KEYS.indexOf(arg as (typeof WEEKDAY_KEYS)[number]);
      return wd < 0 ? { reason: "malformed" } : { date: onOrAfter(today, wd) };
    }
    case "nextweekday": {
      // "Next Friday" = the Friday of next week (§4.4). Weeks start Monday.
      const wd = WEEKDAY_KEYS.indexOf(arg as (typeof WEEKDAY_KEYS)[number]);
      if (wd < 0) return { reason: "malformed" };
      const monday = addDays(today, -((weekdayOf(today) + 6) % 7) + 7);
      return { date: addDays(monday, (wd + 6) % 7) };
    }
    case "date": {
      const [y, m, d] = arg.split("-").map(Number);
      if (!y || !m || !d || m > 12 || d < 1 || d > daysInMonth(y, m)) return { reason: "malformed" };
      return { date: arg };
    }
    case "monthday": {
      const n = Number(arg);
      if (!n || n > 31) return { reason: "malformed" };
      const [y, m] = today.split("-").map(Number) as [number, number];
      for (let i = 0; i < 13; i++) {
        const month = ((m - 1 + i) % 12) + 1;
        const year = y + Math.floor((m - 1 + i) / 12);
        if (n > daysInMonth(year, month)) continue;
        const date = `${year}-${String(month).padStart(2, "0")}-${String(n).padStart(2, "0")}`;
        if (date >= today) return { date };
      }
      return { reason: "malformed" };
    }
    case "in_days":
      return { date: addDays(today, Number(arg)) };
    case "in_weeks":
      return { date: addDays(today, Number(arg) * 7) };
    case "monthend": {
      const [y, m] = today.split("-").map(Number) as [number, number];
      let date = lastWorkingDayOfMonth(y, m, cal);
      if (date < today) date = m === 12 ? lastWorkingDayOfMonth(y + 1, 1, cal) : lastWorkingDayOfMonth(y, m + 1, cal);
      return { date };
    }
    case "quarterend": {
      const [y, m] = today.split("-").map(Number) as [number, number];
      let date = lastWorkingDayOfQuarter(y, m, cal);
      if (date < today) {
        const next = Math.ceil(m / 3) * 3 + 1;
        date = next > 12 ? lastWorkingDayOfQuarter(y + 1, 1, cal) : lastWorkingDayOfQuarter(y, next, cal);
      }
      return { date };
    }
    case "weekend":
      return { date: onOrAfter(today, 6) };
    case "end_of_week":
      // Not defined by the documents; the user decided Coey asks (decision D8).
      return { reason: "end_of_week" };
    case "festival": {
      const date = (FESTIVAL_DATES[arg] ?? []).find((d) => d >= today);
      return date ? { date: addDays(date, offsetDays ?? 0) } : { reason: "unknown_festival" };
    }
    default:
      return { reason: "malformed" };
  }
}

function resolveMinutes(time: string, cal: HolderCalendar, mode: Mode): number | null {
  if (time === "eod") return mode === "home" ? cal.homeEnd : cal.workEnd;
  if (time.startsWith("partofday:")) return PART_OF_DAY[time.slice("partofday:".length)] ?? null;
  return parseMinutes(time);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Deterministic reading of an explicit date phrase ("November 30", "30 Nov",
 * "30th", "15/10") when the model labelled the time but left `day` empty.
 * Calendar maths only; it never decides whether text is a task.
 */
export function explicitDayFromPhrase(phrase: string, today: string): string | null {
  const p = phrase.toLowerCase();
  const year = Number(today.slice(0, 4));
  const pick = (month: number, day: number, explicitYear?: number): string | null => {
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(explicitYear ?? year, month)) return null;
    let date = `${explicitYear ?? year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!explicitYear && date < today) date = `${year + 1}${date.slice(4)}`;
    return `date:${date}`;
  };
  const monthIndex = (word: string) => MONTHS.indexOf(word.slice(0, 3)) + 1;
  let m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\b(?:\s+(\d{4}))?/.exec(p);
  if (m && monthIndex(m[2]!) > 0) return pick(monthIndex(m[2]!), Number(m[1]), m[3] ? Number(m[3]) : undefined);
  m = /\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?/.exec(p);
  if (m && monthIndex(m[1]!) > 0) return pick(monthIndex(m[1]!), Number(m[2]), m[3] ? Number(m[3]) : undefined);
  m = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/.exec(p);
  if (m) return pick(Number(m[2]), Number(m[1]), m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : undefined);
  m = /\b(\d{1,2})(?:st|nd|rd|th)\b/.exec(p);
  if (m) return `monthday:${Number(m[1])}`;
  return null;
}

/** Resolve one time expression in the holder's calendar. `dayChoice` answers an end-of-week question. */
export function resolveTimeExpr(
  expr: TimeExpr,
  now: number,
  cal: HolderCalendar,
  mode: Mode,
  dayChoice?: string,
): ResolvedTime {
  const phrase = expr.phrase;
  const today = localParts(now, cal.timezone).date;
  if (!expr.day && !dayChoice) {
    const day = explicitDayFromPhrase(phrase, today);
    if (day) expr = { ...expr, day };
  }
  if (!expr.day && !expr.time && !dayChoice) return { ok: false, phrase, reason: "empty" };

  let date: string | null = dayChoice ?? null;
  if (!date && expr.day) {
    const day = resolveDay(expr.day, today, cal, expr.offset_days);
    if ("reason" in day) return { ok: false, phrase, reason: day.reason };
    date = day.date;
  }

  let minutes: number | null = null;
  if (expr.time) {
    minutes = resolveMinutes(expr.time, cal, mode);
    if (minutes === null) return { ok: false, phrase, reason: "malformed" };
  }

  const boundary = expr.boundary ?? (minutes !== null ? "at" : "by");
  let rolledToTomorrow = false;
  if (!date) {
    date = today;
    if (minutes !== null && zonedInstant(today, minutes, cal.timezone) <= now) {
      date = addDays(today, 1);
      rolledToTomorrow = true;
    }
  }

  const windowEnd = mode === "home" ? cal.homeEnd : cal.workEnd;
  const windowStart = mode === "home" ? cal.homeStart : cal.workStart;
  const at = zonedInstant(date, minutes ?? (boundary === "before" ? windowStart : windowEnd), cal.timezone);
  return {
    ok: true,
    at,
    date,
    minutes,
    precision: minutes === null ? "date" : "time",
    boundary,
    phrase,
    ...(rolledToTomorrow ? { rolledToTomorrow } : {}),
  };
}

/** V2.7: the weekday the user said does not match the explicit date. */
export function weekdayMismatch(expr: TimeExpr, resolved: ResolvedTime): boolean {
  if (!expr.said_weekday || !resolved.ok || !expr.day?.startsWith("date:")) return false;
  return WEEKDAY_KEYS[weekdayOf(resolved.date)] !== expr.said_weekday;
}

const WEEKDAY_WORD = "(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)";
const MONTH_WORD = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*";

function weekdayKey(word: string): (typeof WEEKDAY_KEYS)[number] {
  return WEEKDAY_KEYS.find((k) => word.toLowerCase().startsWith(k))!;
}

/** The coming date with day-of-month `n` (in `month` when given), or null when no such date exists. */
function comingMonthDay(today: string, n: number, month: number | null): string | null {
  if (n < 1 || n > 31) return null;
  const [y, m] = today.split("-").map(Number) as [number, number];
  for (let i = 0; i < 25; i++) {
    const mm = ((m - 1 + i) % 12) + 1;
    const yy = y + Math.floor((m - 1 + i) / 12);
    if (month && mm !== month) continue;
    if (n > daysInMonth(yy, mm)) continue;
    const date = `${yy}-${String(mm).padStart(2, "0")}-${String(n).padStart(2, "0")}`;
    if (date >= today) return date;
  }
  return null;
}

export type WeekdayDateConflict = {
  /** V2.7: "Friday 14th". V2.5: "every Monday on the 14th". */
  check: "V2.7" | "V2.5";
  said: (typeof WEEKDAY_KEYS)[number];
  /** The date the number names. */
  date: string;
  /** The said weekday nearest that date (V2.7 only). */
  alt: string | null;
  phrase: string;
};

/**
 * Reads a weekday typed next to a day number straight from the text, so a model that
 * quietly "corrects" the date can never hide the clash (spec V2.7 and V2.5).
 */
export function weekdayDateConflict(text: string, today: string): WeekdayDateConflict | null {
  const s = text.toLowerCase();
  const ord = "(\\d{1,2})(?:st|nd|rd|th)?";
  const notTime = "(?!\\s*(?:am|pm|a\\.m|p\\.m|:|\\.\\d|baje|o'?clock|hrs?|hours?|mins?|minutes?|days?|weeks?|months?|bags?|units?|pcs|kg|%))";
  const every = new RegExp(`\\b(?:every|each|har)\\s+${WEEKDAY_WORD}\\b`).exec(s);
  if (every) {
    const num = new RegExp(`\\b(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(st|nd|rd|th)\\b${notTime}`).exec(s);
    if (num) {
      const date = comingMonthDay(today, Number(num[1]), null);
      const said = weekdayKey(every[1]!);
      if (date && WEEKDAY_KEYS[weekdayOf(date)] !== said) return { check: "V2.5", said, date, alt: null, phrase: `${every[0]} ${num[0].trim()}` };
    }
    return null;
  }
  const patterns = [
    new RegExp(`\\b${WEEKDAY_WORD},?\\s+(?:the\\s+)?${ord}(?:\\s+(?:of\\s+)?${MONTH_WORD})?\\b${notTime}`),
    new RegExp(`\\b${ord}(?:\\s+(?:of\\s+)?${MONTH_WORD})?,?\\s+(?:on\\s+)?(?:a\\s+)?${WEEKDAY_WORD}\\b`),
  ];
  for (const [i, re] of patterns.entries()) {
    const m = re.exec(s);
    if (!m) continue;
    const [wdWord, nStr, monWord] = i === 0 ? [m[1]!, m[2]!, m[3]] : [m[3]!, m[1]!, m[2]];
    const month = monWord ? MONTHS.indexOf(monWord.slice(0, 3)) + 1 || null : null;
    const date = comingMonthDay(today, Number(nStr), month);
    if (!date) continue;
    const said = weekdayKey(wdWord);
    const actual = weekdayOf(date);
    if (WEEKDAY_KEYS[actual] === said) continue;
    // The said weekday closest to the typed date, never in the past.
    const target = WEEKDAY_KEYS.indexOf(said);
    const forward = (target - actual + 7) % 7;
    const back = addDays(date, forward - 7);
    const alt = forward <= 3 || back < today ? addDays(date, forward) : back;
    return { check: "V2.7", said, date, alt, phrase: m[0].trim() };
  }
  return null;
}

export type TypedDay = { phrase: string; day: string; start: number; event: boolean; /** "for X" or "X's": names the event on its own. */ strong: boolean };

const DAY_WORDS: Array<[RegExp, (m: RegExpExecArray) => string]> = [
  [/\b(?:day after (?:tomm?orr?ow|tomorow|tmrw)|parso|ellundi)\b/g, () => "day_after_tomorrow"],
  [/\b(?:tomm?orr?ow|tomorow|tmrw|tmr|2moro|kal|repu)(?:['’]?s)?\b/g, () => "tomorrow"],
  [/\b(?:today|2day|aaj|tonight|tonite)(?:['’]?s)?\b/g, () => "today"],
  [/\bnext week(?:['’]?s)?\b/g, () => "nextweekday:mon"],
  [/\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?:['’]?s)?\b/g, (m) => `${m[1] ? "nextweekday" : "weekday"}:${weekdayKey(m[2]!)}`],
];

/**
 * Day words read straight from the typed line, each marked as naming the event or not.
 * "for X", "X's" / "Xs" and "expires / deadline / due X" name the event. Used only to
 * fill a slot the model left empty, never to overrule a slot it filled.
 */
export function typedDays(text: string): TypedDay[] {
  const s = text.toLowerCase();
  const found: TypedDay[] = [];
  for (const [re, day] of DAY_WORDS) {
    for (const m of s.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      if (found.some((f) => start < f.start + f.phrase.length && end > f.start)) continue;
      // A weekday followed by a day number belongs to V2.7, not to this reader.
      if (/^\s*,?\s*(the\s+)?\d/.test(s.slice(end))) continue;
      const before = s.slice(Math.max(0, start - 40), start);
      const clause = before.split(/[,;.]| and | but /).pop() ?? "";
      // "today's", "friday's", or the apostrophe-less "todays" / "tomorrows" ("fridays" is a repeat, not this).
      const possessive = /['’]s$/.test(m[0]) || /^(today|2day|tomm?orr?ow|tomorow|tmrw)s$/.test(m[0]);
      const strong = possessive || /\bfor\s+(the\s+)?$/.test(before);
      const event = strong || /\b(expires?|expiry|deadline|due|ends?|closes?|show|review|meeting|match|flight)\b/.test(clause);
      found.push({ phrase: text.slice(start, end), day: day(m as RegExpExecArray), start, event, strong });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Candidate days for "end of week": the coming Friday, Saturday and Sunday. */
export function endOfWeekChoices(now: number, cal: HolderCalendar): Array<{ date: string; label: string }> {
  const today = localParts(now, cal.timezone).date;
  return [
    { date: onOrAfter(today, 5), label: "Friday" },
    { date: onOrAfter(today, 6), label: "Saturday" },
    { date: onOrAfter(today, 0), label: "Sunday" },
  ].filter((c) => c.date >= today);
}
