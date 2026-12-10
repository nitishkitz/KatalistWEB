/**
 * A Coey push as Figma 46 draws it: the sender is "Coey" and the line reads "headline · detail"
 * ("Meera sent you a Thing · Review the Orion sample invoice"). A headline that already ends a
 * sentence is followed by a plain space ("Morning! 3 need you, 13 can wait.").
 */
export function coeyPushText(title: string, body: string | null | undefined): { title: string; body: string } {
  const head = (title ?? "").trim();
  const detail = (body ?? "").trim();
  const text = !head ? detail : !detail ? head : `${head}${/[.!?]$/.test(head) ? " " : " · "}${detail}`;
  return { title: "Coey", body: text.slice(0, 140) };
}
