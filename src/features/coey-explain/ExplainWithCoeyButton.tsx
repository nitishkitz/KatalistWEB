import type { MouseEvent } from "react";
import { Sparkles } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { openExplain } from "./explain-store";
import { canExplainFile, type ExplainFileRef } from "./file-ref";

type Props = {
  /** Cheap to build: nothing is signed or downloaded until the person clicks. */
  file: ExplainFileRef;
  variant?: "toolbar" | "icon" | "menu-item";
  className?: string;
};

/**
 * The one "Explain with Coey" control used on every file surface. Renders nothing for file types Coey
 * cannot read (images, video, legacy .xls/.doc), so no button appears that would only fail.
 */
export function ExplainWithCoeyButton({ file, variant = "icon", className }: Props) {
  if (!canExplainFile(file.name, file.mime)) return null;
  const open = (e?: MouseEvent | Event) => {
    // Many file rows are themselves buttons or links: do not also open or download the file.
    e?.stopPropagation?.();
    if (e && "preventDefault" in e) e.preventDefault();
    openExplain(file);
  };
  const label = `Explain ${file.name} with Coey`;

  if (variant === "menu-item")
    return (
      <DropdownMenuItem onSelect={() => openExplain(file)} className={className}>
        <Sparkles className="mr-2 h-3.5 w-3.5" /> Explain with Coey
      </DropdownMenuItem>
    );

  if (variant === "toolbar")
    return (
      <button
        type="button"
        onClick={open}
        aria-label={label}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 text-xs font-medium text-violet-700 transition-colors hover:bg-violet-100",
          className,
        )}
      >
        <Sparkles className="h-3.5 w-3.5" aria-hidden /> Explain with Coey
      </button>
    );

  return (
    <button
      type="button"
      onClick={open}
      aria-label={label}
      title="Explain with Coey"
      className={cn(
        "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-violet-600 transition-colors hover:bg-violet-50 hover:text-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300",
        className,
      )}
    >
      <Sparkles className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}
