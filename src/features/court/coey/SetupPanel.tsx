import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, ImagePlus, Loader2, RotateCcw, TriangleAlert, X } from "lucide-react";
import { authedFetch } from "@/lib/authed-fetch";
import type { ConversationMessage } from "@/domain/coey/conversation-history";
import { leaveOutUnresolved, nextSetupQuestion, type SetupPlan, type SetupQuestion } from "@/domain/coey/setup-plan";
import { runSetup, setupSteps, type SetupProgress, type SetupStep } from "./run-setup";

const MAX_COVER_BYTES = 5 * 1024 * 1024;
const button =
  "min-h-8 rounded-lg px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} bg-violet-600 text-white hover:bg-violet-700`;
const quiet = `${button} text-slate-600 hover:bg-slate-100`;

/**
 * Coey "Set up": understands one prompt, asks one question at a time, previews every step and
 * runs only after Confirm. Free-text replies go to the server; choices are applied locally.
 */
export function SetupPanel({
  prompt,
  mode,
  files,
  onClose,
}: {
  prompt: string;
  mode: "work" | "home";
  /** Attached in Magic Box; uploaded to the tossed Thing. */
  files: File[];
  /** `completed` is true once any step has run, so the caller can refresh and clear the composer. */
  onClose: (completed: boolean) => void;
}) {
  const [history, setHistory] = useState<ConversationMessage[]>([]);
  const [plan, setPlan] = useState<SetupPlan | null>(null);
  const [question, setQuestion] = useState<SetupQuestion | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [cover, setCover] = useState<File | null>(null);
  const [run, setRun] = useState<{ steps: SetupStep[]; progress: SetupProgress } | null>(null);
  const [running, setRunning] = useState(false);
  const key = useRef(crypto.randomUUID());
  const abort = useRef<AbortController | null>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const coverUrl = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => { if (coverUrl) URL.revokeObjectURL(coverUrl); }, [coverUrl]);

  const send = async (text: string) => {
    const nextHistory: ConversationMessage[] = [...history, { role: "user", content: text }];
    abort.current?.abort();
    const controller = (abort.current = new AbortController());
    setBusy(true);
    setError(null);
    try {
      const res = await authedFetch("/api/coey/setup", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ history: nextHistory, plan }),
      });
      const data = (await res.json()) as { plan?: SetupPlan; question?: SetupQuestion; message?: string };
      if (!res.ok || !data.plan || !data.question) throw new Error(data.message || "Coey could not prepare the setup.");
      setPlan(data.plan);
      setQuestion(data.question);
      setHistory([...nextHistory, { role: "assistant", content: data.question.text }]);
      setReply("");
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Coey could not prepare the setup.");
    } finally {
      if (abort.current === controller) setBusy(false);
    }
  };

  // The first turn is the prompt itself.
  useEffect(() => {
    void send(prompt);
    return () => abort.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one request per mounted prompt
  }, [prompt]);

  /** Choices change the plan locally; no model call is needed for them. */
  const update = (next: SetupPlan) => {
    setPlan(next);
    setQuestion(nextSetupQuestion(next));
  };

  const pickCover = (file: File | undefined) => {
    if (!file || !plan) return;
    if (!file.type.startsWith("image/") || file.size > MAX_COVER_BYTES) {
      setError("Choose an image under 5 MB.");
      return;
    }
    setError(null);
    setCover(file);
    update({ ...plan, cover: "chosen" });
  };

  const confirm = async () => {
    if (!plan || running) return;
    const inputs = { plan, mode, files, cover, idempotencyKey: key.current };
    const start = run ?? { steps: setupSteps(inputs), progress: {} };
    setRunning(true);
    try {
      await runSetup(inputs, start.steps, start.progress, (steps, progress) => setRun({ steps, progress }));
    } finally {
      setRunning(false);
    }
  };

  const preview = plan && question?.kind === "confirm" ? setupSteps({ plan, files, cover }) : null;
  const finished = run && !running;
  const failed = run?.steps.some((s) => s.status === "failed");
  const containerId = run?.progress.containerId;

  return (
    <section aria-label="Coey setup" className="relative z-10 mb-3 flex max-h-[60dvh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-[0_12px_40px_rgba(15,23,42,0.16)]">
      <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-3 py-2">
        <div aria-live="polite" className="min-w-0">
          <h2 className="text-sm font-semibold leading-5">
            {run ? (running ? "Setting up…" : failed ? "Some steps did not finish" : "All set") : busy ? "Reading your request…" : (question?.text ?? "Set up")}
          </h2>
          {error ? <p className="mt-0.5 text-xs text-rose-600">{error}</p> : null}
        </div>
        <button type="button" aria-label="Close setup" onClick={() => onClose(Boolean(run))} disabled={running} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50">
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-sm">
        {run ? (
          <ol className="space-y-1.5">
            {run.steps.map((s) => (
              <li key={s.id} className="flex items-start gap-2">
                <StepIcon status={s.status} />
                <span className="min-w-0">
                  {s.label}
                  {s.message ? <span className="block text-xs text-slate-500">{s.message}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        ) : preview ? (
          <>
            <ol className="list-decimal space-y-1 pl-5">
              {preview.map((s) => <li key={s.id}>{s.label}</li>)}
            </ol>
            {coverUrl ? <img src={coverUrl} alt="" className="mt-2 h-16 w-28 rounded-md object-cover" /> : null}
            {[...(plan?.notes ?? []), ...(files.length && plan?.thing ? ["Files are attached to the Thing; Coey does not read them."] : [])].map((n) => (
              <p key={n} className="mt-2 text-xs text-slate-500">{n}</p>
            ))}
          </>
        ) : question?.kind === "cover" ? (
          <div className="flex items-center gap-2">
            <input ref={coverInput} type="file" accept="image/*" hidden onChange={(e) => pickCover(e.target.files?.[0])} />
            <button type="button" className={primary} onClick={() => coverInput.current?.click()}>
              <ImagePlus className="mr-1.5 inline h-4 w-4" aria-hidden="true" />Upload picture
            </button>
            <button type="button" className={quiet} onClick={() => plan && update({ ...plan, cover: "skip" })}>Skip</button>
          </div>
        ) : question?.kind === "people" ? (
          <button type="button" className={quiet} onClick={() => plan && update(leaveOutUnresolved(plan))}>Leave them out</button>
        ) : null}
      </div>

      <footer className="flex shrink-0 items-center gap-2 border-t border-slate-100 px-3 py-2">
        {finished ? (
          <>
            {containerId && plan ? (
              <Link to={plan.target === "list" ? "/lists/$listId" : "/buckets/$bucketId"} params={plan.target === "list" ? { listId: containerId } : { bucketId: containerId }} onClick={() => onClose(true)} className={quiet}>
                Open {plan.target === "list" ? "List" : "Bucket"}
              </Link>
            ) : null}
            <span className="flex-1" />
            {failed ? <button type="button" className={primary} onClick={() => void confirm()}><RotateCcw className="mr-1.5 inline h-4 w-4" aria-hidden="true" />Retry failed steps</button>
              : <button type="button" className={primary} onClick={() => onClose(true)}>Done</button>}
          </>
        ) : run ? null : (
          <form className="flex flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (reply.trim() && !busy) void send(reply.trim()); }}>
            <input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              maxLength={800}
              autoFocus={question?.kind === "name"}
              aria-label="Reply to Coey"
              placeholder={question?.kind === "name" ? "Name it…" : "Change anything? Reply to Coey"}
              className="min-h-8 min-w-0 flex-1 rounded-lg border border-slate-200 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            {busy ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label="Working" /> : null}
            {preview ? <button type="button" className={primary} disabled={busy} onClick={() => void confirm()}>Confirm</button> : null}
          </form>
        )}
      </footer>
    </section>
  );
}

function StepIcon({ status }: { status: SetupStep["status"] }) {
  if (status === "running") return <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-violet-600" aria-label="Running" />;
  if (status === "done") return <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Done" />;
  if (status === "warning") return <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-label="Done with a problem" />;
  if (status === "failed") return <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-label="Failed" />;
  return <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-300" aria-label="Waiting" />;
}
