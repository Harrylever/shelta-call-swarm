const PATTERNS = [
  /\bstop (calling|phoning|ringing|disturbing)\b/,
  /\b(do not|don't|never)\b( ever)? (call|phone|ring|disturb)\b.{0,25}\b(again|any ?more)\b/,
  /\b(remove|delete) my number\b/,
  /\btake my number off\b/,
];

/**
 * The plain ways of asking for no more calls, caught without a model so that
 * they always count. "Not now" is not one of them.
 */
export function asksNotToBeCalled(text: string): boolean {
  const said = text.toLowerCase().replaceAll('’', "'");
  return PATTERNS.some((pattern) => pattern.test(said));
}
