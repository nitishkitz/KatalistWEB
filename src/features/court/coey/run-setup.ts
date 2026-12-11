import type { SetupPlan } from "@/domain/coey/setup-plan";
import { rpcAddListMember, rpcAddToBucket, rpcCreateBucket, rpcCreateList } from "@/features/things/rpc";
import { uploadListCover } from "@/features/lists/list-cover-upload";
import { rpcCreateListMeeting } from "@/features/lists/use-list-meetings";
import { uploadThingAttachment } from "@/features/things/attachments";
import { saveThingDescription } from "@/features/things/description/save-description";
import type { DescriptionDocument } from "@/features/things/description/document";
import { commitCoeyItems } from "./commit";

export type SetupInputs = {
  plan: SetupPlan;
  mode: "work" | "home";
  files: File[];
  cover: File | null;
  /** One key per setup, so a retried toss replays instead of creating duplicates. */
  idempotencyKey: string;
};

export type StepStatus = "pending" | "running" | "done" | "warning" | "failed";
export type SetupStep = { id: string; label: string; status: StepStatus; message?: string };
/** Ids created so far; a retry continues from here. */
export type SetupProgress = { containerId?: string; thingIds?: string[] };

const quote = (s: string) => `“${s}”`;
const names = (plan: SetupPlan) => plan.members.map((m) => m.name.split(/\s+/)[0]).join(", ");
const fileNote = (n: number) => (n ? ` with ${n} file${n === 1 ? "" : "s"}` : "");
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The preview: one line per step, in the order they run. */
export function setupSteps({ plan, files, cover }: Pick<SetupInputs, "plan" | "files" | "cover">): SetupStep[] {
  const steps: Array<Omit<SetupStep, "status">> = [];
  const isList = plan.target === "list";
  steps.push({ id: "create", label: `Create ${isList ? "List" : "Bucket"} ${quote(plan.name)}` });
  if (isList && cover) steps.push({ id: "cover", label: "Add the cover picture" });
  for (const m of plan.members)
    steps.push({ id: `member:${m.profileId}`, label: `Add ${m.name} as ${m.role === "view_only" ? "view only" : "collaborator"}` });
  if (plan.thing) {
    const to = isList && plan.members.length ? `toss it to ${names(plan)}` : "keep it for you";
    steps.push({ id: "thing", label: `Create ${quote(plan.thing.title)}${fileNote(files.length)} and ${to}` });
  }
  if (isList && plan.meeting) {
    const minutes = Math.round((Date.parse(plan.meeting.endsAt) - Date.parse(plan.meeting.startsAt)) / 60_000);
    steps.push({ id: "meeting", label: `Schedule ${quote(plan.meeting.title)} on ${when(plan.meeting.startsAt)} (${minutes} min)` });
  }
  return steps.map((s) => ({ ...s, status: "pending" }));
}

const describe = (text: string): DescriptionDocument => ({
  type: "doc",
  content: text.split("\n").map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })),
});

const failure = (e: unknown) => (e instanceof Error && e.message ? e.message : "Something went wrong.");

/**
 * Runs the steps in order. Steps already done are skipped, so calling this again is a retry.
 * Nothing is undone: if creation fails the rest is not attempted; any other failure is reported
 * on its own line and the remaining steps still run.
 */
export async function runSetup(
  input: SetupInputs,
  steps: SetupStep[],
  progress: SetupProgress,
  onChange: (steps: SetupStep[], progress: SetupProgress) => void,
): Promise<void> {
  const { plan } = input;
  const current = steps.map((s) => ({ ...s }));
  const set = (id: string, status: StepStatus, message?: string) => {
    const s = current.find((x) => x.id === id);
    if (s) Object.assign(s, { status, message });
    onChange(current.map((x) => ({ ...x })), { ...progress });
  };
  const added = new Set(current.filter((s) => s.id.startsWith("member:") && s.status === "done").map((s) => s.id.slice(7)));

  for (const step of current) {
    if (step.status === "done" || step.status === "warning") continue;
    set(step.id, "running");
    try {
      const warning = await runStep(step.id);
      set(step.id, warning ? "warning" : "done", warning ?? undefined);
    } catch (e) {
      set(step.id, "failed", failure(e));
      if (step.id === "create") return;
    }
  }

  async function runStep(id: string): Promise<string | null> {
    if (id === "create") {
      const created =
        plan.target === "list"
          ? await rpcCreateList({ name: plan.name, context: input.mode, description: plan.description })
          : ((await rpcCreateBucket(plan.name, input.mode)) as { id: string });
      progress.containerId = created.id;
      return null;
    }
    const containerId = progress.containerId!;
    if (id === "cover") {
      await uploadListCover(containerId, input.cover!);
      return null;
    }
    if (id.startsWith("member:")) {
      const member = plan.members.find((m) => `member:${m.profileId}` === id)!;
      await rpcAddListMember(containerId, member.profileId, member.role);
      added.add(member.profileId);
      return null;
    }
    if (id === "thing") return createThing(containerId);
    if (id === "meeting") {
      await rpcCreateListMeeting(containerId, plan.meeting!.title, new Date(plan.meeting!.startsAt), new Date(plan.meeting!.endsAt));
      return null;
    }
    return null;
  }

  async function createThing(containerId: string): Promise<string | null> {
    const thing = plan.thing!;
    const isList = plan.target === "list";
    const holders = isList ? plan.members.filter((m) => added.has(m.profileId)) : [];
    const base = {
      title: thing.title,
      text_raw: thing.title,
      kind: "task",
      mode: input.mode,
      list_id: isList ? containerId : null,
      lane: "next",
      rule_id: "setup",
    };
    if (!progress.thingIds) {
      const items = holders.length
        ? holders.map((h) => ({ ...base, holder_profile_id: h.profileId, group: "group-1" }))
        : [base];
      const result = await commitCoeyItems(input.idempotencyKey, items);
      progress.thingIds = result.things.map((t) => t.thing_id);
    }
    const problems: string[] = [];
    for (const thingId of progress.thingIds) {
      if (thing.description) await saveThingDescription(thingId, describe(thing.description), 0).catch(() => problems.push("description"));
      for (const file of input.files) await uploadThingAttachment(thingId, file).catch(() => problems.push(file.name));
      if (!isList) await rpcAddToBucket(containerId, thingId).catch(() => problems.push("Bucket link"));
    }
    return problems.length ? `Created, but these could not be saved: ${[...new Set(problems)].join(", ")}.` : null;
  }
}
