import { webSearchConfig } from "./web-search";
type Capability = { enabled: boolean; reason: string };
/** Enabling a key is not an integration. Unimplemented adapters fail closed. */
export function coeyCapabilities(
  env: Record<string, string | undefined> = process.env,
): Record<string, Capability> {
  return {
    discussion: {
      enabled: Boolean(env.SARVAM_API_KEY || env.CODE_ACTIVITY_SARVAM_API_KEY),
      reason: "Discussion uses the configured Sarvam text model.",
    },
    thoughtDraft: { enabled: true, reason: "Editable draft; nothing is created until Toss." },
    flightQuotes: {
      enabled: false,
      reason: "Live flight prices and seat availability are not connected.",
    },
    webSearch: webSearchConfig(env)
      ? { enabled: true, reason: "Public web search through Coey's own SearXNG; only the person's own words are sent, never their Katalist data." }
      : { enabled: false, reason: "Live web research is not connected." },
    referenceImages: {
      enabled: true,
      reason:
        "Public Wikimedia Commons references, with source and licence attribution; explicit search only.",
    },
    imageGenerate: { enabled: false, reason: "Image generation is not connected." },
    imageUnderstand: { enabled: false, reason: "Image understanding is not connected." },
    fileExtract: {
      enabled: true,
      reason:
        "Text, CSV, Markdown and JSON up to 1 MB; a maximum 6,000-character excerpt per file. PDF/image understanding is not connected.",
    },
    durableHistory: {
      enabled:
        env.KATALIST_COEY_CONVERSATION_ENABLED === "true" &&
        env.KATALIST_COEY_RETENTION_READY === "true",
      reason:
        "Requires the private-history migration, retention notice, deletion and cleanup activation.",
    },
  };
}
