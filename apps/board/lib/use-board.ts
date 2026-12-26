'use client';

import { useEffect, useState } from 'react';
import type { BoardState } from '../../api/src/board/board-state';

const RETRY_MS = 3_000;
const isOver = (state: BoardState) => state.status === 'DONE' || state.status === 'FAILED';

/** Follows a search live. Every message is the whole state, so there is nothing to merge. */
export function useBoard(initial: BoardState): { state: BoardState; connected: boolean } {
  const [state, setState] = useState(initial);
  const [connected, setConnected] = useState(true);
  const over = isOver(state);

  useEffect(() => {
    if (over) return;
    let events: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      events = new EventSource(`/api/swarms/${initial.id}/events`);
      events.onmessage = (event: MessageEvent<string>) => {
        setConnected(true);
        setState(JSON.parse(event.data) as BoardState);
      };
      events.onerror = () => {
        setConnected(false);
        // The browser retries a dropped connection itself, but not a refused one.
        if (events.readyState === EventSource.CLOSED) retry = setTimeout(open, RETRY_MS);
      };
    };
    open();
    return () => {
      clearTimeout(retry);
      events.close();
    };
  }, [initial.id, over]);

  return { state, connected: connected || over };
}
