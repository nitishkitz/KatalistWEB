export function CourtRefreshNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <p className="mb-2 flex items-center gap-2 text-[12px] text-muted-foreground" role="status">
      Could not refresh the Court. Showing your last loaded Things.
      <button
        type="button"
        onClick={onRetry}
        className="font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Retry
      </button>
    </p>
  );
}
