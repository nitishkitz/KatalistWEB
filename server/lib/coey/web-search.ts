import { createHash } from "node:crypto";
import { checkRateLimit } from "../assistant-limits";

/**
 * Coey's public web search through a self-hosted, unmodified SearXNG (AGPL-3.0)
 * reached over HTTP. Off unless COEY_SEARCH_URL is set. Only a short query made of
 * the person's own words is sent (the agent's privacy checks decide that); results
 * are bounded, plain text and http(s) links only. Nothing here throws into a turn.
 */
export type WebResult = { title: string; url: string; site: string; snippet: string; engine: string };
export type WebSearchOutcome = { results: WebResult[]; unavailable?: "unreachable" | "limit" };
export type WebSearcher = (query: string, signal: AbortSignal) => Promise<WebSearchOutcome>;
export type WebSearchConfig = { url: string; key: string | null };

export const WEB_SEARCH_LIMITS = { results: 6, title: 160, snippet: 400, query: 120, perMinute: 10, perDay: 100, cacheMs: 6 * 3600_000 } as const;

/** Off when COEY_SEARCH_URL is unset or KATALIST_WEB_SEARCH=off. */
export function webSearchConfig(env: Record<string, string | undefined> = process.env): WebSearchConfig | null {
  if (env.KATALIST_WEB_SEARCH?.trim() === "off") return null;
  const raw = env.COEY_SEARCH_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    // Plain http only for a SearXNG on this machine (local development).
    if (u.protocol === "http:" && !["127.0.0.1", "localhost", "::1", "[::1]"].includes(u.hostname)) return null;
    return { url: u.toString().replace(/\/+$/, ""), key: env.COEY_SEARCH_KEY?.trim() || null };
  } catch {
    return null;
  }
}

const plain = (v: unknown, max: number) =>
  typeof v === "string"
    ? v.replace(/<[^>]*>/g, " ")
        .replace(/&(?:nbsp|amp|quot|#39|lt|gt);/g, (m) => ({ "&nbsp;": " ", "&amp;": "&", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">" })[m] ?? " ")
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";

/** A public http(s) link without credentials; anything else is dropped. */
export function safeLink(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const u = new URL(value);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return null;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[)/i.test(u.hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(u.hostname)) return null;
    if (!u.hostname.includes(".")) return null;
    return u;
  } catch {
    return null;
  }
}

/** SearXNG JSON (`format=json`) to at most 6 bounded results, de-duplicated by host and path. */
export function parseSearxng(body: unknown): WebResult[] {
  const rows = (body as { results?: unknown[] } | null)?.results;
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const out: WebResult[] = [];
  for (const raw of rows) {
    const r = (raw ?? {}) as { url?: unknown; title?: unknown; content?: unknown; engine?: unknown };
    const u = safeLink(r.url);
    const title = plain(r.title, WEB_SEARCH_LIMITS.title);
    if (!u || !title) continue;
    const key = `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, url: u.toString(), site: u.hostname.replace(/^www\./, ""), snippet: plain(r.content, WEB_SEARCH_LIMITS.snippet), engine: plain(r.engine, 30) });
    if (out.length >= WEB_SEARCH_LIMITS.results) break;
  }
  return out;
}

async function boundedJson(response: Response, max = 524288): Promise<unknown> {
  if (!response.ok || !response.body) throw new Error(`search_${response.status}`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) throw new Error("search_too_large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** One SearXNG request. Errors and timeouts come back as `unavailable`, never thrown (except the caller's own abort). */
export async function searchSearxng(query: string, config: WebSearchConfig, signal: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<WebSearchOutcome> {
  const url = `${config.url}/search?${new URLSearchParams({ q: query.slice(0, WEB_SEARCH_LIMITS.query), format: "json", safesearch: "1", language: "auto" })}`;
  try {
    const response = await fetchImpl(url, {
      headers: { accept: "application/json", ...(config.key ? { "x-coey-key": config.key } : {}) },
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
    });
    return { results: parseSearxng(await boundedJson(response)) };
  } catch (error) {
    if (signal.aborted) throw error;
    return { results: [], unavailable: "unreachable" };
  }
}

/** Cache and budget kept in Supabase (service role); the in-memory fallback is used when it is missing. */
export type WebSearchStore = {
  consume: (userId: string) => Promise<boolean | null>;
  get: (hash: string) => Promise<WebResult[] | null>;
  put: (hash: string, results: WebResult[]) => Promise<void>;
};

/** Hash of the normalised query; the raw query text is never stored. */
export const queryHash = (q: string) => createHash("sha256").update(q.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim()).digest("hex");

const memory = new Map<string, { at: number; results: WebResult[] }>();
export function resetWebSearchMemory() {
  memory.clear();
}

export function createWebSearcher(opts: { userId: string; config: WebSearchConfig; store?: WebSearchStore | null; fetchImpl?: typeof fetch; now?: () => number; debug?: (what: string, detail: unknown) => void }): WebSearcher {
  const now = opts.now ?? Date.now;
  return async (query, signal) => {
    const q = query.replace(/\s+/g, " ").trim().slice(0, WEB_SEARCH_LIMITS.query);
    const hash = queryHash(q);
    const hit = memory.get(hash);
    if (hit && now() - hit.at < WEB_SEARCH_LIMITS.cacheMs) return { results: hit.results };
    const stored = await opts.store?.get(hash).catch(() => null);
    if (stored?.length) {
      memory.set(hash, { at: now(), results: stored });
      return { results: stored };
    }
    // Budget: the database decides when it can; otherwise this instance does.
    const allowed = await opts.store?.consume(opts.userId).catch(() => null);
    const ok = allowed ?? (checkRateLimit(`web:min:${opts.userId}`, { limit: WEB_SEARCH_LIMITS.perMinute, windowMs: 60_000 }, now()).ok
      && checkRateLimit(`web:day:${opts.userId}`, { limit: WEB_SEARCH_LIMITS.perDay, windowMs: 86_400_000 }, now()).ok);
    if (!ok) return { results: [], unavailable: "limit" };
    const out = await searchSearxng(q, opts.config, signal, opts.fetchImpl);
    opts.debug?.("web_search", { results: out.results.length, unavailable: out.unavailable ?? null });
    if (out.results.length) {
      memory.set(hash, { at: now(), results: out.results });
      if (memory.size > 300) for (const [k, v] of memory) if (now() - v.at >= WEB_SEARCH_LIMITS.cacheMs || memory.size > 300) memory.delete(k);
      await opts.store?.put(hash, out.results).catch(() => {});
    }
    return out;
  };
}

type RpcClient = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };

/** The Supabase store, through service-role RPCs from migration 20261212090000_coey_web_search. */
export function supabaseWebSearchStore(admin: RpcClient): WebSearchStore {
  return {
    consume: async (userId) => {
      const { data, error } = await admin.rpc("consume_coey_web_search_budget", { p_user_id: userId });
      return error || typeof data !== "boolean" ? null : data;
    },
    get: async (hash) => {
      const { data, error } = await admin.rpc("coey_web_search_cache_get", { p_query_hash: hash });
      if (error || !Array.isArray(data)) return null;
      return parseSearxng({ results: data.map((r: { url?: unknown; title?: unknown; snippet?: unknown; engine?: unknown }) => ({ url: r.url, title: r.title, content: r.snippet, engine: r.engine })) });
    },
    put: async (hash, results) => {
      await admin.rpc("coey_web_search_cache_put", { p_query_hash: hash, p_results: results });
    },
  };
}
