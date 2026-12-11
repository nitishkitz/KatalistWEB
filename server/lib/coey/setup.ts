import { conversationHistory, type ConversationMessage } from "../../../src/domain/coey/conversation-history";
import {
  nextSetupQuestion,
  validateSetupPlan,
  type SetupPerson,
  type SetupPlan,
  type SetupQuestion,
} from "../../../src/domain/coey/setup-plan";

const SYSTEM = [
  "Extract a Katalist setup request into JSON only:",
  '{"target":"list"|"bucket","name":string|null,"description":string|null,',
  '"members":[{"mention":string,"role":"collaborator"|"view_only"}],',
  '"thing":{"title":string,"description":string|null}|null,',
  '"meeting":{"title":string|null,"start":"YYYY-MM-DDTHH:MM","minutes":number|null}|null}',
  "Rules: a List is shared; a Bucket is private. name is the List/Bucket name the user gave, else null.",
  "members: every person the user names, mention copied exactly as typed without @; role view_only only when the user says view only / read only / viewer, else collaborator.",
  "thing: the one task the user wants sent to everyone (for example \"go through the BRD\"), title as a short imperative; null if none.",
  "meeting: only when the user asks for a call or meeting; start is local time in the given timezone, resolved from words like \"tomorrow 9pm\" using now; minutes only if stated.",
  "currentPlan is what was agreed so far: keep it and apply only the changes in the latest user message.",
  "Never invent people, names, dates or files. Uploaded file contents are not available to you.",
].join("\n");

/** "YYYY-MM-DDTHH:MM" on the wall clock in `timeZone`. */
function localStamp(ms: number, timeZone: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(ms)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** The agreed plan in the model's own vocabulary (names, local times), without ids. */
function currentPlan(plan: SetupPlan | null, timeZone: string) {
  if (!plan) return null;
  const minutes = plan.meeting ? Math.round((Date.parse(plan.meeting.endsAt) - Date.parse(plan.meeting.startsAt)) / 60_000) : null;
  return {
    target: plan.target,
    name: plan.name || null,
    description: plan.description,
    members: plan.members.map((m) => ({ mention: m.name, role: m.role })),
    thing: plan.thing,
    meeting: plan.meeting ? { title: plan.meeting.title, start: localStamp(Date.parse(plan.meeting.startsAt), timeZone), minutes } : null,
  };
}

export type SetupTurn = { plan: SetupPlan; question: SetupQuestion };

export async function prepareSetup(
  history: ConversationMessage[],
  previous: SetupPlan | null,
  ctx: { people: SetupPerson[]; timezone: string; now: number },
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<SetupTurn> {
  const key = process.env.SARVAM_API_KEY || process.env.CODE_ACTIVITY_SARVAM_API_KEY;
  if (!key) throw new Error("Setup is not configured.");
  const safe = conversationHistory(history);
  const response = await fetchImpl("https://api.sarvam.ai/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    headers: { "Content-Type": "application/json", "api-subscription-key": key },
    body: JSON.stringify({
      model: process.env.SARVAM_MODEL || "sarvam-105b",
      reasoning_effort: null,
      max_tokens: 900,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        {
          role: "user",
          content: JSON.stringify({
            discussion: safe,
            currentPlan: currentPlan(previous, ctx.timezone),
            visiblePeople: ctx.people.map((p) => p.name),
            timezone: ctx.timezone,
            now: localStamp(ctx.now, ctx.timezone),
          }),
        },
      ],
    }),
  });
  if (!response.ok) throw new Error("Coey could not read the setup right now.");
  const content = (await response.json())?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("The setup response was incomplete.");
  const userText = safe.filter((t) => t.role === "user").map((t) => t.content).join("\n");
  const plan = validateSetupPlan(JSON.parse(content), { ...ctx, userText, previous });
  return { plan, question: nextSetupQuestion(plan) };
}
