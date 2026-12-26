import { apiUrl } from '../../../../../lib/api';

/** Passes the API's live updates through, so the API needs no public address for browsers. */
export async function GET(request: Request, { params }: RouteContext<'/api/swarms/[id]/events'>) {
  const { id } = await params;
  const upstream = await fetch(apiUrl(`/swarms/${encodeURIComponent(id)}/events`), {
    cache: 'no-store',
    signal: request.signal,
  }).catch(() => null);
  if (!upstream?.ok) return new Response(null, { status: upstream?.status ?? 502 });
  return new Response(upstream.body, {
    headers: {
      'content-type': 'text/event-stream',
      // Compressing or buffering would hold updates back.
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}
