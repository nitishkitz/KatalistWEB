/**
 * The user must have written the person's name as a whole word ("Raj" does not match "Rajesh").
 * A generic self label ("Me", "You") never verifies a person: it appears in almost any text.
 */
export function namesPersonExactly(source: string, name: string): boolean {
  const n = name.trim().toLocaleLowerCase();
  if (n.length < 2 || n === "me" || n === "you") return false;
  const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(source.toLocaleLowerCase());
}
