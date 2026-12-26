import 'server-only';

/** The API is only ever reached from this server, never from the browser. */
export const apiUrl = (path: string) =>
  new URL(path, process.env.API_URL ?? 'http://localhost:4000');

/** Null when there is nothing there. */
export async function fromApi<T>(path: string): Promise<T | null> {
  const response = await fetch(apiUrl(path), {
    cache: 'no-store',
    signal: AbortSignal.timeout(5_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The API answered with status ${response.status}`);
  return (await response.json()) as T;
}
