import type { ThingFile } from "@/domain/thing";
import { readableKind } from "@/domain/coey/file-text/extract";
import { EXPLAIN_LIMITS, formatBytes as formatFileSize } from "@/domain/coey/file-text/limits";

/**
 * One file Coey can be asked to explain, whatever screen it came from. `getUrl` returns a URL the
 * browser can fetch (signed storage URLs are rewritten to the same-origin proxy, so there is no CORS
 * issue); `refreshUrl` re-signs an expired link. Access is unchanged: a person can only explain a file
 * they can already open.
 */
export type ExplainFileRef = {
  /** Stable identity for the session cache (storage path or file id). */
  key: string;
  name: string;
  mime?: string | null;
  size?: number | null;
  getUrl: () => Promise<string | null | undefined>;
  refreshUrl?: () => Promise<string | null | undefined>;
};

/** True when Coey has a reader for this file type (PDF, .xlsx, .docx, CSV, text). */
export function canExplainFile(name: string, mime?: string | null): boolean {
  return readableKind(name, mime) !== null;
}

export function fromThingFile(file: ThingFile): ExplainFileRef {
  return {
    key: file.storageKey ?? file.id,
    name: file.name,
    mime: file.mimeType,
    getUrl: async () => file.url,
    refreshUrl: file.storageKey
      ? async () => {
          const { resignThingAttachmentUrl } = await import("@/features/things/attachments");
          return resignThingAttachmentUrl(file.storageKey as string);
        }
      : undefined,
  };
}

export function fromChatAttachment(a: { key: string; name: string; mime?: string | null; size?: number | null; url?: string | null }): ExplainFileRef {
  return { key: a.key, name: a.name, mime: a.mime, size: a.size, getUrl: async () => a.url };
}

export function fromHubFile(f: { id: string; name: string; storagePath: string | null; mime?: string | null; size?: number | null }): ExplainFileRef {
  const sign = async () => {
    if (!f.storagePath) return null;
    const { getHubFileUrl } = await import("@/features/hub/use-hub-files");
    return getHubFileUrl(f.storagePath);
  };
  return { key: f.storagePath || f.id, name: f.name, mime: f.mime, size: f.size, getUrl: sign, refreshUrl: sign };
}

/** Bucket note files, call documents and any other shape that already carries a URL. */
export function fromUrlFile(f: { key?: string; path?: string; name: string; mime?: string | null; size?: number | null; url?: string | null }): ExplainFileRef {
  return { key: f.key ?? f.path ?? f.url ?? f.name, name: f.name, mime: f.mime, size: f.size, getUrl: async () => f.url };
}

/** A user-facing download failure (expired link, too big, network). */
export class FileFetchError extends Error {}

async function tryFetch(url: string, signal: AbortSignal): Promise<Response | null> {
  try {
    const res = await fetch(url, { signal, credentials: "same-origin" });
    return res.ok ? res : null;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

/** Downloads the file bytes in the browser, re-signing once if the link has expired. */
export async function fetchFileBlob(ref: ExplainFileRef, signal: AbortSignal): Promise<Blob> {
  const tooBig = () =>
    new FileFetchError(`This file is larger than ${formatFileSize(EXPLAIN_LIMITS.maxBytes)}, which is the most Coey can read.`);
  if (ref.size && ref.size > EXPLAIN_LIMITS.maxBytes) throw tooBig();
  const first = await ref.getUrl();
  let res = first ? await tryFetch(first, signal) : null;
  if (!res && ref.refreshUrl) {
    const fresh = await ref.refreshUrl();
    if (fresh) res = await tryFetch(fresh, signal);
  }
  if (!res) throw new FileFetchError("Coey could not open this file. The link may have expired; reopen the page and try again.");
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > EXPLAIN_LIMITS.maxBytes) throw tooBig();
  const blob = await res.blob();
  if (blob.size > EXPLAIN_LIMITS.maxBytes) throw tooBig();
  return blob;
}
