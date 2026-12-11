import { useRef } from "react";
import { CoeyStatusComment } from "./CoeyStatusComment";
import { ActivityTimeline } from "./ActivityTimeline";
import type { CoeyStatusSummary } from "../coey-status-summary";
import type * as React from "react";
import { MentionInput, type MentionInputHandle } from "@/features/mentions/MentionInput";
import type { MentionPerson } from "@/features/mentions/mention-trigger";
import type { SelectedMention } from "@/features/lists/chat-mentions";
import { format } from "date-fns";
import { AtSign, Loader2, Lock, Paperclip, Play, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ExplainWithCoeyButton } from "@/features/coey-explain/ExplainWithCoeyButton";
import { fromThingFile } from "@/features/coey-explain/file-ref";
import { PersonAvatar } from "@/components/katalist/PersonAvatar";
import { useAvatarUrl } from "@/features/people/directory";
import type { ThingFile } from "@/features/things/PDFViewer";
import type { WorkStatus } from "@/domain/thing";
import type { ThingReference } from "@/features/thing-references/thing-reference";
import { ThingReferenceDraftTray } from "@/features/thing-references/ThingReferenceDraftTray";
import { ThingReferenceList } from "@/features/thing-references/ThingReferencesSection";

function initialsForName(name: string) {
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return initials || "?";
}

// Keep a short burst from one person visually together, but start a new
// message group after a pause so later replies don't appear appended to an
// earlier visit to the thread.
const COMMENT_BATCH_WINDOW_MS = 5 * 60 * 1000;

function isSameCommentBatch(previous: CommentEntry | undefined, current: CommentEntry): boolean {
  if (!previous) return false;
  const sameAuthor = previous.authorActorId && current.authorActorId
    ? previous.authorActorId === current.authorActorId
    : previous.author === current.author;
  const previousAt = Date.parse(previous.at);
  const currentAt = Date.parse(current.at);
  return sameAuthor && Number.isFinite(previousAt) && Number.isFinite(currentAt) && Math.abs(currentAt - previousAt) <= COMMENT_BATCH_WINDOW_MS;
}

export type CommentEntry = {
  id: string;
  author: string;
  authorActorId?: string | null;
  body: string;
  at: string;
  avatarUrl?: string | null;
  sending?: boolean;
  attachments?: ThingFile[];
  thingReferences?: ThingReference[];
};

export type ActivityEntry = {
  id: string;
  event: string;
  at: string;
};

function CommentAttachments({ attachments, onFileSelect, mine }: { attachments: ThingFile[]; onFileSelect?: (file: ThingFile) => void; mine: boolean }) {
  return (
    <div className={cn("mt-1.5 flex flex-wrap gap-1.5", mine && "justify-end")}>
      {attachments.map((att) => {
        const isImg = att.type === "image" || att.type === "png" || att.type === "jpg";
        const isVid = att.type === "video";
        return (
          <div
            key={att.id}
            className="group/att flex items-center rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300"
          >
          <button
            type="button"
            onClick={() => onFileSelect?.(att)}
            className="flex items-center gap-2 rounded-xl p-1.5 text-left cursor-pointer"
          >
            {isImg && att.url ? (
              <img src={att.url} alt={att.name} className="h-9 w-9 rounded-lg object-cover border border-slate-200" />
            ) : isVid ? (
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-50 text-purple-600 border border-purple-200">
                <Play className="h-3.5 w-3.5 fill-current" />
              </div>
            ) : (
              <span
                className={cn(
                  "flex h-7 px-1.5 items-center justify-center rounded text-[11px] font-bold uppercase",
                  att.type === "pdf"
                    ? "bg-red-50 text-red-600 border border-red-200"
                    : att.type === "excel"
                      ? "bg-emerald-50 text-emerald-600 border border-emerald-200"
                      : att.type === "docx"
                        ? "bg-blue-50 text-blue-600 border border-blue-200"
                        : "bg-slate-100 text-slate-600 border border-slate-200",
                )}
              >
                {att.type}
              </span>
            )}
            <div className="min-w-0 pr-1">
              <p className="text-[12px] font-semibold text-slate-900 group-hover/att:text-primary truncate max-w-[140px]">{att.name}</p>
              {att.sizeLabel && <p className="text-[12px] text-muted-foreground font-medium">{att.sizeLabel}</p>}
            </div>
          </button>
          {(att.url || att.storageKey) && <ExplainWithCoeyButton file={fromThingFile(att)} className="mr-1" />}
          </div>
        );
      })}
    </div>
  );
}

/**
 * One chat message. The viewer's own messages sit on the right in a violet
 * bubble with no avatar; everyone else's sit on the left with their avatar
 * and name. Consecutive messages from one person within a short window are
 * grouped, so only the first in a burst carries the name and time.
 */
function CommentRow({
  author,
  body,
  at,
  avatarUrl: explicitAvatar,
  sending,
  attachments,
  thingReferences,
  onFileSelect,
  continuation = false,
  mine = false,
}: {
  author: string;
  body: string;
  at: string;
  avatarUrl?: string | null;
  sending?: boolean;
  attachments?: ThingFile[];
  thingReferences?: ThingReference[];
  onFileSelect?: (file: ThingFile) => void;
  continuation?: boolean;
  mine?: boolean;
}) {
  const avatarUrl = useAvatarUrl(author, null, explicitAvatar);
  const stamp = sending ? (
    <span className="inline-flex items-center gap-1">
      <Loader2 className="h-2.5 w-2.5 animate-spin text-primary" />
      Sending…
    </span>
  ) : (
    format(new Date(at), "MMM d · h:mm a")
  );

  return (
    <div
      className={cn(
        "flex gap-2 px-1 transition-opacity",
        mine ? "flex-row-reverse" : "flex-row",
        continuation ? "pt-0.5" : "pt-2.5",
        sending && "opacity-75",
      )}
    >
      {!mine ? (
        <span className="w-6 shrink-0">
          {!continuation ? <PersonAvatar name={author} initials={initialsForName(author)} src={avatarUrl} size={24} /> : null}
        </span>
      ) : null}
      <div className={cn("flex min-w-0 max-w-[78%] flex-col", mine ? "items-end" : "items-start")}>
        {!continuation ? (
          <div className={cn("mb-1 flex items-baseline gap-1.5 leading-none", mine && "flex-row-reverse")}>
            <p className="truncate text-[12px] font-semibold text-foreground">{mine ? "You" : author}</p>
            <time dateTime={at} className="shrink-0 text-[12px] text-muted-foreground">{stamp}</time>
          </div>
        ) : null}
        {body ? (
          <p
            className={cn(
              "whitespace-pre-wrap break-words px-3 py-2 text-[13px] leading-[1.4]",
              mine
                ? "rounded-2xl rounded-tr-md bg-[#7c4ddf] text-white"
                : "rounded-2xl rounded-tl-md bg-[#f1f2f7] text-slate-900",
              continuation && (mine ? "rounded-tr-2xl" : "rounded-tl-2xl"),
            )}
          >
            {body}
          </p>
        ) : null}
        {thingReferences && thingReferences.length > 0 ? (
          <ThingReferenceList references={thingReferences} className="mt-1.5 grid w-full gap-2" />
        ) : null}
        {attachments && attachments.length > 0 ? <CommentAttachments attachments={attachments} onFileSelect={onFileSelect} mine={mine} /> : null}
      </div>
    </div>
  );
}

/**
 * T09 item 5: the Comments/Activity tabbed section, pulled out of both
 * ThingDetailContent variant render trees. ThingDetailContent still owns
 * the comment/attachment draft state, thread.post mutation, and every
 * rpc* call the default variant's "more actions" overflow can trigger --
 * this component only renders the tab bar, comment/activity lists, and
 * composer, and calls the `on*` callback props it is given.
 *
 * `moreActionsButton`/`moreActionsPanel` are default-only slots: the
 * default panel's "..." overflow (Catch/Nudge/Sort/Cancel/Shred, Edit Due
 * Date, Assign outside Katalist) has no court-variant equivalent at all
 * (court exposes those as its own dedicated Catch/Sort buttons and never
 * shows Nudge/Cancel/Shred/AssignOutside), so -- like ThingAttachments --
 * it is intentionally not forced into a symmetrical two-variant shape.
 * ThingDetailContent still builds that panel's JSX and owns every mutation
 * inside it; this component just renders it in the right slot.
 */
export type ThingDiscussionProps = {
  variant: "default" | "court";
  tab: "comments" | "activity";
  onTabChange: (tab: "comments" | "activity") => void;
  comments: CommentEntry[];
  coeySummary?: CoeyStatusSummary;
  /** The viewer's actor id: their own comments render on the right. */
  myActorId?: string | null;
  /** Preview sessions only: their local comments carry a name, not an actor id. */
  myName?: string | null;
  commentsHasMore: boolean;
  commentsOlderError: boolean;
  commentsLoadingOlder: boolean;
  onLoadOlderComments: () => void;
  commentsError: boolean;
  /** Re-reads the first page of comments after a failed load. */
  onRetryComments?: () => void;
  unreadCommentCount: number;
  events: ActivityEntry[];
  activityHasMore: boolean;
  activityOlderError: boolean;
  activityLoadingOlder: boolean;
  onLoadOlderActivity: () => void;
  activityError: boolean;
  commentAttachments: ThingFile[];
  onRemoveCommentAttachment: (id: string) => void;
  comment: string;
  onCommentChange: (value: string) => void;
  onSubmitComment: () => void;
  /** Thing references staged in the composer, with paste and remove handlers owned by the caller's draft. */
  stagedThingReferences?: ThingReference[];
  onRemoveThingReference?: (thingId: string) => void;
  onComposerPaste?: React.ClipboardEventHandler<HTMLElement>;
  /** People who can be @mentioned (Thing participants + List members). */
  mentionPeople?: MentionPerson[];
  mentions?: SelectedMention[];
  onMentionsChange?: (value: string, mentions: SelectedMention[]) => void;
  postIsPending: boolean;
  attachmentsUploading?: boolean;
  onOpenCommentFileDialog: () => void;
  commentFileInput: React.ReactNode;
  onFileSelect?: (file: ThingFile) => void;
  /** default-only */
  canComment?: boolean;
  workStatus?: WorkStatus;
  hasMoreActions?: boolean;
  moreActionsButton?: React.ReactNode;
  moreActionsPanel?: React.ReactNode;
};

export function ThingDiscussion({
  variant,
  tab,
  onTabChange,
  comments,
  coeySummary,
  myActorId = null,
  myName = null,
  commentsHasMore,
  commentsOlderError,
  commentsLoadingOlder,
  onLoadOlderComments,
  commentsError,
  onRetryComments,
  unreadCommentCount,
  events,
  activityHasMore,
  activityOlderError,
  activityLoadingOlder,
  onLoadOlderActivity,
  activityError,
  commentAttachments,
  onRemoveCommentAttachment,
  comment,
  onCommentChange,
  onSubmitComment,
  stagedThingReferences = [],
  onRemoveThingReference,
  onComposerPaste,
  mentionPeople = [],
  mentions = [],
  onMentionsChange,
  postIsPending,
  attachmentsUploading = false,
  onOpenCommentFileDialog,
  commentFileInput,
  onFileSelect,
  canComment,
  workStatus,
  moreActionsButton,
  moreActionsPanel,
}: ThingDiscussionProps): React.ReactNode {
  const mentionRef = useRef<MentionInputHandle | null>(null);
  // An optimistic comment has no actor id until the server confirms it; it
  // is always the viewer's own.
  const isMine = (entry: CommentEntry) =>
    Boolean(entry.sending && !entry.authorActorId) ||
    Boolean(myActorId && entry.authorActorId === myActorId) ||
    Boolean(!entry.authorActorId && myName && entry.author === myName);
  const commentsLoadError = commentsError && comments.length === 0 ? (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-red-100 bg-red-50/70 px-3 py-2 text-xs text-destructive">
      <span>Couldn't load comments.</span>
      {onRetryComments ? (
        <button type="button" onClick={onRetryComments} className="shrink-0 rounded-md border border-red-200 bg-white px-2 py-1 font-semibold text-red-600 hover:bg-red-50">
          Retry
        </button>
      ) : null}
    </div>
  ) : null;
  const changeComment = (value: string, next: SelectedMention[]) => {
    if (onMentionsChange) onMentionsChange(value, next);
    else onCommentChange(value);
  };
  if (variant === "court") {
    return (
      <div className="pt-3">
        <div className="flex items-center gap-6 border-b border-border/60 pb-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onTabChange("comments")}
              className={cn(
                "text-[12px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer pb-2 -mb-2",
                tab === "comments"
                  ? "text-[#975ee2] border-b-2 border-[#975ee2]"
                  : "text-[#2b2e55] hover:text-[#000533]",
              )}
            >
              <span>Comments</span>
              <span
                className={cn(
                  "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[12px] font-medium",
                  tab === "comments" ? "bg-[#f0eafe] text-[#975ee2]" : "bg-[#eef0f6] text-[#2b2e55]",
                )}
              >
                {comments.length}{commentsHasMore ? "+" : ""}
              </span>
            </button>
            {unreadCommentCount > 0 && (unreadCommentCount < comments.length || commentsHasMore) && (
              <span className="text-[12px] font-medium text-[#975ee2] pb-2 -mb-2">
                {unreadCommentCount} new
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onTabChange("activity")}
            className={cn(
              "text-[12px] font-medium transition-colors cursor-pointer pb-2 -mb-2",
              tab === "activity"
                ? "text-[#975ee2] border-b-2 border-[#975ee2]"
                : "text-[#2b2e55] hover:text-[#000533]",
            )}
          >
            Activity
          </button>
        </div>

        {tab === "comments" ? (
          <div className="space-y-2 pt-2">
            {coeySummary ? <CoeyStatusComment summary={coeySummary} /> : null}
            {commentsHasMore || commentsOlderError ? (
              <button type="button" disabled={commentsLoadingOlder} onClick={onLoadOlderComments} className="w-full rounded-lg border border-border px-3 py-2 text-xs text-primary disabled:opacity-50">
                {commentsLoadingOlder ? "Loading older comments…" : commentsOlderError ? "Couldn't load older comments. Retry" : "Load older comments"}
              </button>
            ) : null}
            {commentsLoadError}
            {comments.length === 0 ? (coeySummary ? null : (
              <p className="text-[12px] text-muted-foreground py-3 italic text-center">
                No comments yet.
              </p>
            )) : (
              <div>
                {comments.map((entry, idx) => {
                  const unread = unreadCommentCount;
                  const isFirstNew = unread > 0 && idx === Math.max(0, comments.length - unread);
                  const continuesPrevious = !isFirstNew && isSameCommentBatch(comments[idx - 1], entry);
                  return (
                    <div key={entry.id}>
                      {isFirstNew && (
                        <div className="relative my-2 flex items-center justify-center">
                          <div className="absolute inset-0 flex items-center">
                            <div className="w-full border-t border-blue-500" />
                          </div>
                          <span className="relative bg-white px-3 text-[12px] font-semibold text-blue-600">
                            New comments
                          </span>
                        </div>
                      )}
                      <CommentRow
                        author={entry.author}
                        avatarUrl={entry.avatarUrl}
                        body={entry.body}
                        at={entry.at}
                        sending={entry.sending}
                        attachments={entry.attachments}
                        thingReferences={entry.thingReferences}
                        onFileSelect={onFileSelect}
                        continuation={continuesPrevious}
                        mine={isMine(entry)}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {/* Comment attachments preview */}
            {commentAttachments.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5 animate-in fade-in slide-in-from-bottom-1">
                {commentAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-800"
                  >
                    {att.type === "image" && att.url ? (
                      <img src={att.url} alt={att.name} className="h-4 w-4 rounded object-cover" />
                    ) : (
                      <span
                        className={cn(
                          "flex h-[18px] px-1 items-center justify-center rounded text-[12px] font-bold uppercase",
                          att.type === "pdf"
                            ? "bg-red-50 text-red-600 border border-red-200"
                            : att.type === "excel"
                              ? "bg-emerald-50 text-emerald-600 border border-emerald-200"
                              : att.type === "docx"
                                ? "bg-blue-50 text-blue-600 border border-blue-200"
                                : att.type === "video"
                                  ? "bg-purple-50 text-purple-600 border border-purple-200"
                                  : "bg-slate-100 text-slate-600",
                        )}
                      >
                        {att.type}
                      </span>
                    )}
                    <span className="max-w-[130px] truncate">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => onRemoveCommentAttachment(att.id)}
                      className="ml-0.5 flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`Remove ${att.name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Reply input box */}
            {commentFileInput}
            {onRemoveThingReference ? (
              <ThingReferenceDraftTray references={stagedThingReferences} onRemove={onRemoveThingReference} className="mt-3 grid gap-2" />
            ) : null}
            <form
              onPasteCapture={onComposerPaste}
              onSubmit={(e) => {
                e.preventDefault();
                onSubmitComment();
              }}
              className="flex items-center gap-2 rounded-[9px] border border-[#e9ecf4] bg-[#fdfdfe] px-3 py-2 mt-4"
            >
              <button
                type="button"
                onClick={onOpenCommentFileDialog}
                className="text-muted-foreground hover:text-foreground transition-colors p-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                title="Attach file (photo, video, doc, excel, etc.)"
                aria-label="Attach file"
              >
                <Paperclip className="h-4 w-4" />
              </button>
              <MentionInput
                ref={mentionRef}
                value={comment}
                mentions={mentions}
                people={mentionPeople}
                onChange={changeComment}
                placeholder="Reply to this Thing..."
                disabled={postIsPending}
                ariaLabel="Reply to this Thing"
                className="w-full bg-transparent text-[12px] text-foreground placeholder:text-muted-foreground outline-none py-1"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mentionRef.current?.openMention()}
                disabled={postIsPending || mentionPeople.length === 0}
                className="text-muted-foreground hover:text-foreground transition-colors p-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring rounded disabled:opacity-40 disabled:cursor-not-allowed"
                aria-label="Mention someone"
                title={mentionPeople.length === 0 ? "No one to mention yet" : "Mention someone"}
              >
                <AtSign className="h-4 w-4" />
              </button>
              <button
                type="submit"
                disabled={(!comment.trim() && commentAttachments.length === 0 && stagedThingReferences.length === 0) || postIsPending || attachmentsUploading}
                className="rounded-[6px] bg-[#975ee2] hover:brightness-95 text-white font-medium text-[12px] px-3.5 py-1.5 transition disabled:opacity-50 cursor-pointer"
              >
                Send
              </button>
            </form>
          </div>
        ) : (
          <ActivityTimeline
            events={events}
            hasMore={activityHasMore}
            olderError={activityOlderError}
            loadingOlder={activityLoadingOlder}
            onLoadOlder={onLoadOlderActivity}
            error={activityError}
          />
        )}
      </div>
    );
  }

  return (
    <div className="border-t border-border/70 bg-white px-5 py-4">
      <div className="flex items-center gap-5">
        {!canComment ? <Lock className="h-3.5 w-3.5 text-muted-foreground" /> : null}
        {(["comments", "activity"] as const).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => onTabChange(id)}
            className={cn(
              "border-b-2 px-1 pb-2 text-[12px] font-medium capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring",
              tab === id
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground",
            )}
          >
            {id}
            {id === "comments" && comments.length > 0 ? (
              <span className="ml-1 text-[12px] text-primary">{comments.length}{commentsHasMore ? "+" : ""}</span>
            ) : null}
          </button>
        ))}
        {moreActionsButton}
      </div>
      {moreActionsPanel}
      <section className="pt-4">
        {tab === "comments" ? (
          <div className="space-y-1.5">
            {coeySummary ? <CoeyStatusComment summary={coeySummary} /> : null}
            {commentsHasMore || commentsOlderError ? (
              <button type="button" disabled={commentsLoadingOlder} onClick={onLoadOlderComments} className="w-full rounded-md border border-border px-2 py-1 text-xs text-primary disabled:opacity-50">
                {commentsLoadingOlder ? "Loading older comments…" : commentsOlderError ? "Couldn't load older comments. Retry" : "Load older comments"}
              </button>
            ) : null}
            {commentsLoadError}
            {comments.length === 0 ? (coeySummary ? null : (
              <p className="text-[12px] text-muted-foreground">No comments yet.</p>
            )) : (
              comments.map((c, idx) => (
                <CommentRow
                  key={c.id}
                  author={c.author}
                  avatarUrl={c.avatarUrl}
                  body={c.body}
                  at={c.at}
                  sending={c.sending}
                  attachments={c.attachments}
                  thingReferences={c.thingReferences}
                  onFileSelect={onFileSelect}
                  continuation={isSameCommentBatch(comments[idx - 1], c)}
                  mine={isMine(c)}
                />
              ))
            )}
            <form
              className="flex flex-col gap-2"
              onPasteCapture={onComposerPaste}
              onSubmit={(e) => {
                e.preventDefault();
                onSubmitComment();
              }}
            >
              {onRemoveThingReference ? (
                <ThingReferenceDraftTray references={stagedThingReferences} onRemove={onRemoveThingReference} className="grid gap-2" />
              ) : null}
              {commentAttachments.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {commentAttachments.map((att) => (
                    <span key={att.id} className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[12px]">
                      <span className="truncate max-w-[100px]">{att.name}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveCommentAttachment(att.id)}
                        className="flex h-6 w-6 items-center justify-center rounded outline-none hover:bg-slate-200/70 focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`Remove ${att.name}`}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onOpenCommentFileDialog}
                  className="h-7 w-7 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title="Attach file"
                  aria-label="Attach file"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                </button>
                <MentionInput
                  ref={mentionRef}
                  value={comment}
                  mentions={mentions}
                  people={mentionPeople}
                  onChange={changeComment}
                  disabled={!canComment || postIsPending}
                  placeholder={postIsPending ? "Sending…" : "Write a comment… (@ to mention)"}
                  ariaLabel="Write a comment"
                  className="h-7 w-full rounded-md border border-border bg-white px-2 text-[12px] outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={!canComment || (!comment.trim() && commentAttachments.length === 0 && stagedThingReferences.length === 0) || postIsPending || attachmentsUploading}
                  className="inline-flex items-center gap-1 h-7 rounded-md bg-primary px-2.5 text-[12px] text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                >
                {postIsPending ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Sending…</span>
                  </>
                ) : (
                  <span>Post</span>
                )}
              </button>
              </div>
            </form>
            {workStatus === "sorted" ? (
              <p className="text-[12px] text-muted-foreground">
                Comments stay open. They don’t reopen Sorted.
              </p>
            ) : null}
          </div>
        ) : (
          <ActivityTimeline
            events={events}
            hasMore={activityHasMore}
            olderError={activityOlderError}
            loadingOlder={activityLoadingOlder}
            onLoadOlder={onLoadOlderActivity}
            error={activityError}
          />
        )}
      </section>
    </div>
  );
}
