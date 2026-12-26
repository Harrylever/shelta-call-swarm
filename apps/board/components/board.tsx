'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { BoardState } from '../../api/src/board/board-state';
import { laneReach } from '../lib/lane';
import { useBoard } from '../lib/use-board';
import { askInWords, clock, day, nairaShort, tally } from '../lib/words';
import { CallRow } from './call-row';
import { StudentPanel } from './student-panel';

export function Board({ initial }: { initial: BoardState }) {
  const { state, connected } = useBoard(initial);
  const elapsed = useElapsed(state);
  const { ask, calls } = state;

  return (
    <main className="board">
      <header className="top">
        <Link href="/" className="wordmark">
          Shelta
        </Link>
        <p role="status">
          {connected
            ? calls.length > 0 && calls.every((call) => call.simulated) && 'Simulated landlords'
            : 'Connection lost. Trying again.'}
        </p>
      </header>

      {!ask ? (
        <section className="quiet">
          <h1>{state.status === 'INTAKE' ? 'A student is on the phone.' : 'Nobody was called.'}</h1>
          <p>
            {state.status === 'INTAKE'
              ? 'Shelta’s AI is asking what room they need. The landlord calls start here when they say yes.'
              : 'The student’s call ended before they agreed to any landlord being phoned.'}
          </p>
        </section>
      ) : (
        <>
          <section className="ask">
            <div>
              <h1>{askInWords(ask)}</h1>
              <p>
                Needed by {day(ask.moveInBy)}. {countsInWords(state)}
              </p>
            </div>
            <p className="clock">
              <time>{clock(elapsed)}</time>
              {state.calledBackAt ? 'from yes to ringing back' : 'since the student said yes'}
            </p>
          </section>

          <div className="floor">
            <section aria-label="Landlord calls">
              <div className="axis" aria-hidden="true">
                <p>
                  <span>Within budget</span>
                  <b>{nairaShort(ask.budgetMaxNgn)}</b>
                  <span>Over</span>
                </p>
              </div>
              <ol className="calls">
                {calls.map((call) => (
                  <CallRow
                    key={call.id}
                    call={call}
                    budget={ask.budgetMaxNgn}
                    reach={laneReach(ask.budgetMaxNgn, pricesIn(state))}
                  />
                ))}
              </ol>
            </section>
            <StudentPanel state={state} />
          </div>
        </>
      )}
    </main>
  );
}

const pricesIn = (state: BoardState) =>
  state.calls.flatMap(({ offer }) =>
    [offer?.askingPriceNgn, offer?.finalPriceNgn].filter((price) => price != null),
  );

function countsInWords(state: BoardState): string {
  const { dialling, talking, done } = tally(state.calls);
  if (dialling + talking === 0) return `All ${done} calls are over.`;
  return `${dialling} dialling, ${talking} talking, ${done} done.`;
}

/** Runs on the server's clock, and stops when the student is rung back. */
function useElapsed({ dialedAt, calledBackAt, now, status }: BoardState): number {
  const [sinceUpdate, setSinceUpdate] = useState(0);
  const running = !calledBackAt && status !== 'DONE' && status !== 'FAILED';
  useEffect(() => {
    if (!running) return;
    const updatedAt = Date.now();
    setSinceUpdate(0);
    const timer = setInterval(() => setSinceUpdate(Date.now() - updatedAt), 250);
    return () => clearInterval(timer);
  }, [now, running]);

  if (!dialedAt) return 0;
  const until = calledBackAt ? Date.parse(calledBackAt) : Date.parse(now) + sinceUpdate;
  return until - Date.parse(dialedAt);
}
