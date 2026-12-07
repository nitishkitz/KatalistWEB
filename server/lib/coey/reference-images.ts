export type ReferenceImage = {
  id: string;
  title: string;
  thumbnailUrl: string;
  sourceUrl: string;
  artist: string;
  license: string;
  licenseUrl: string;
};
const plain = (value: unknown, max = 180) =>
  typeof value === "string"
    ? value
        .replace(/<[^>]*>/g, "")
        .replace(/&(?:nbsp|amp);/g, " ")
        .trim()
        .slice(0, max)
    : "";
function trustedUrl(value: unknown, host: string, prefix: string): value is string {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      u.hostname === host &&
      u.pathname.startsWith(prefix)
    );
  } catch {
    return false;
  }
}
export function parseReferenceImages(body: unknown): ReferenceImage[] {
  const pages = (body as { query?: { pages?: unknown[] } })?.query?.pages;
  if (!Array.isArray(pages)) return [];
  return pages
    .flatMap((raw) => {
      const p = raw as {
        pageid?: number;
        title?: string;
        imageinfo?: Array<{
          mime?: string;
          thumburl?: string;
          descriptionurl?: string;
          extmetadata?: Record<string, { value?: string }>;
        }>;
      };
      const i = p.imageinfo?.[0],
        m = i?.extmetadata;
      if (
        !Number.isSafeInteger(p.pageid) ||
        !i ||
        !["image/jpeg", "image/png", "image/webp", "image/svg+xml"].includes(i.mime ?? "") ||
        !(
          trustedUrl(i.thumburl, "upload.wikimedia.org", "/wikipedia/commons/") ||
          trustedUrl(i.thumburl, "thumb.wikimedia.org", "/wikipedia/commons/")
        ) ||
        !trustedUrl(i.descriptionurl, "commons.wikimedia.org", "/wiki/File:")
      )
        return [];
      const license = plain(m?.LicenseShortName?.value, 80),
        artist = plain(m?.Artist?.value),
        licenseUrl = m?.LicenseUrl?.value;
      if (!license || !artist || !trustedUrl(licenseUrl, "creativecommons.org", "/")) return [];
      return [
        {
          id: `commons:${p.pageid}`,
          title: plain(p.title?.replace(/^File:/, "")),
          thumbnailUrl: i.thumburl,
          sourceUrl: i.descriptionurl,
          artist,
          license,
          licenseUrl,
        },
      ];
    })
    .slice(0, 4);
}
export async function findReferenceImages(
  query: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ReferenceImage[]> {
  const q = query.trim();
  if (!q || q.length > 160) throw new Error("Use a short public topic, up to 160 characters.");
  const u = new URL("https://commons.wikimedia.org/w/api.php");
  u.search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: q,
    gsrnamespace: "6",
    gsrlimit: "8",
    prop: "imageinfo",
    iiprop: "url|mime|extmetadata",
    iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl",
    iiurlwidth: "640",
  }).toString();
  const r = await fetchImpl(u, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    redirect: "error",
    headers: { "User-Agent": "Katalist/1.0 (reference image lookup)" },
  });
  if (!r.ok || !r.body) throw new Error("Reference images are unavailable right now.");
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 262144) throw new Error("The image source returned too much data.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return parseReferenceImages(JSON.parse(new TextDecoder().decode(bytes)));
}
