import { END_MARKER } from '../call/text-call';

/**
 * Passes a reply through piece by piece without its end marker, which must
 * never be spoken. Returns whether the marker was there.
 */
export async function* splitEndMarker(
  reply: AsyncIterable<string>,
): AsyncGenerator<string, boolean> {
  let held = '';
  for await (const piece of reply) {
    held += piece;
    const at = held.indexOf(END_MARKER);
    if (at >= 0) {
      if (at > 0) yield held.slice(0, at);
      return true;
    }
    const keep = startOfMarkerAtEnd(held);
    if (keep < held.length) yield held.slice(0, held.length - keep);
    held = keep ? held.slice(-keep) : '';
  }
  if (held) yield held;
  return false;
}

/** How many characters at the end of the text could be the marker beginning. */
function startOfMarkerAtEnd(text: string): number {
  for (let length = Math.min(END_MARKER.length - 1, text.length); length > 0; length--) {
    if (text.endsWith(END_MARKER.slice(0, length))) return length;
  }
  return 0;
}
