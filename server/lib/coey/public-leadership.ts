import { findReferenceImages, parseReferenceImages, type ReferenceImage } from "./reference-images";
const EMPEROR_SOURCE = "https://www.kunaicho.go.jp/en/learn/about/history/history01.html";
const OFFICE = String.raw`(?:president|prime minister|emperor|empress|monarch|king|queen|head of state|head of government|ceo|chief executive)`;
/**
 * "Who is the (current) <office> of <place or organisation>?" and "current <office> of <X>".
 * The office must be followed by "of"/"for", so work questions that merely mention an office
 * ("who is handling the CEO deck?", "current status of the CEO visit prep") are not hijacked.
 */
const LEADERSHIP_QUESTION = new RegExp(
  String.raw`\b(?:who(?:'s|’s| is| was)\s+(?:the\s+)?(?:current\s+|present\s+|new\s+)?|(?:the\s+)?current\s+)${OFFICE}\s+(?:of|for)\s+\S`,
  "i",
);
export function isCurrentLeadershipQuestion(question: string): boolean {
  return LEADERSHIP_QUESTION.test(question);
}
export function emperorNameFromOfficialHtml(html: string): string | null {
  for (const m of html.matchAll(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/gi)) {
    const heading = m[1]!
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const match = heading.match(/^His Majesty the Emperor ([\p{L}][\p{L} .'-]{0,70}?)(?:\s*\(|$)/u);
    if (match) return match[1]!.trim();
  }
  return null;
}
async function boundedText(response: Response) {
  if (!response.ok || !response.body) throw new Error("public_source_unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 262144) throw new Error("public_source_too_large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(bytes);
}
/** Exact biography → its associated image file → attributed Commons metadata. No portrait URL is written by the model. */
export async function findPersonPortrait(
  name: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ReferenceImage[]> {
  try {
    const candidates = await findReferenceImages(`${name} portrait`, signal, fetchImpl);
    const portrait = candidates.find(
      (image) =>
        image.title.toLocaleLowerCase().includes(name.toLocaleLowerCase()) &&
        /\bportrait\b/i.test(image.title),
    );
    if (portrait) return [portrait];
  } catch {
    /* Try the exact biography association if the public search is unavailable. */
  }
  const u = new URL("https://en.wikipedia.org/w/api.php");
  u.search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    titles: name,
    prop: "pageimages",
    piprop: "name",
  }).toString();
  const options = {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    redirect: "error" as const,
    headers: { "User-Agent": "Katalist/1.0 (sourced portrait lookup)" },
  };
  const pageData = JSON.parse(await boundedText(await fetchImpl(u, options)));
  const page = pageData.query?.pages?.find(
    (p: { title?: string; pageimage?: string }) =>
      p.title?.toLocaleLowerCase() === name.toLocaleLowerCase() && typeof p.pageimage === "string",
  );
  if (!page) return [];
  const commons = new URL("https://commons.wikimedia.org/w/api.php");
  commons.search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    titles: `File:${page.pageimage}`,
    prop: "imageinfo",
    iiprop: "url|mime|extmetadata",
    iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl",
    iiurlwidth: "480",
  }).toString();
  return parseReferenceImages(
    JSON.parse(await boundedText(await fetchImpl(commons, options))),
  ).slice(0, 1);
}
export async function verifiedLeadershipAnswer(
  question: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<{ text: string; images: ReferenceImage[]; source?: { url: string; label: string } }> {
  // Other current offices fail closed until an authoritative adapter exists.
  if (
    !/\bjapan\b/i.test(question) ||
    !/\b(?:president|emperor|monarch|head of state)\b/i.test(question)
  )
    return {
      text: "I can’t verify the current holder of that office from a connected source yet.",
      images: [],
    };
  const lookupSignal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const response = await fetchImpl(EMPEROR_SOURCE, {
    signal: AbortSignal.any([lookupSignal, AbortSignal.timeout(8000)]),
    redirect: "error",
  });
  const name = emperorNameFromOfficialHtml(await boundedText(response));
  if (!name) throw new Error("public_source_changed");
  let images: ReferenceImage[] = [];
  try {
    images = await findPersonPortrait(name, lookupSignal, fetchImpl);
  } catch {
    /* The verified text can still be shown without a portrait. */
  }
  const correction = /\bpresident\b/i.test(question) ? "Japan has no president. " : "";
  return {
    text: `${correction}Its emperor is **${name}**; a prime minister leads the government.`,
    source: { url: EMPEROR_SOURCE, label: "Imperial Household Agency" },
    images,
  };
}
