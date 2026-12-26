import Link from 'next/link';
import { connection } from 'next/server';
import type { BoardSummary } from '../../api/src/board/board-state';
import { Refresh } from '../components/refresh';
import { fromApi } from '../lib/api';
import { laneReach, lanePosition } from '../lib/lane';
import { askInWords, nairaShort } from '../lib/words';

const STATUS: Record<BoardSummary['status'], string> = {
  INTAKE: 'Starting',
  DIALING: 'Calling now',
  NEGOTIATING: 'Calling now',
  RANKING: 'Comparing rooms',
  CALLING_BACK: 'Calling back',
  DONE: 'Finished',
  FAILED: 'Student not reached',
};

export default async function Home() {
  await connection();
  const swarms = await fromApi<BoardSummary[]>('/swarms').catch(() => null);
  const phone = process.env.STUDENT_LINE;

  return (
    <main className="home">
      <Refresh everyMs={4_000} />
      <header className="top">
        <span className="wordmark">Shelta</span>
      </header>
      <section className="pitch">
        <h1>
          <span>One call from a student.</span> <span>Landlords phoned all at once.</span>
        </h1>
        <p>
          Say the area, the room and the budget. Shelta’s AI phones up to eight landlords together,
          haggles, and rings the student back with the rooms that fit.
        </p>
        {phone && (
          <a className="phone" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>
            Call {phone}
          </a>
        )}
      </section>

      <section className="recent">
        <header>
          <h2>Watch a search</h2>
          {swarms && swarms.length > 0 && (
            <p aria-hidden="true">
              <span>Within budget</span>
              <b>Budget</b>
              <span>Over</span>
            </p>
          )}
        </header>
        {!swarms && <p>The call service isn’t answering. This page keeps trying.</p>}
        {swarms?.length === 0 && (
          <p>No searches yet. The next one shows up here as soon as a student says yes.</p>
        )}
        <ul>
          {swarms?.map((swarm) => (
            <li key={swarm.id}>
              <Link href={`/swarm/${swarm.id}`}>
                <span>
                  <b>{askInWords(swarm.ask)}</b>
                  <small>
                    {STATUS[swarm.status]}, {swarm.calls} landlords
                  </small>
                </span>
                <PriceStrip swarm={swarm} />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

/** Every landlord's price on one line, around the budget. */
function PriceStrip({ swarm: { ask, prices } }: { swarm: BoardSummary }) {
  const budget = ask.budgetMaxNgn;
  const reach = laneReach(budget, prices.map((price) => price.ngn));
  const within = prices.filter((price) => price.fits).length;
  return (
    <span
      className="strip"
      role="img"
      aria-label={`${prices.length} prices, ${within} fit the budget of ${nairaShort(budget)}`}
    >
      {prices.map(({ ngn, fits }, i) => (
        <i
          key={i}
          className={fits ? 'fits' : ''}
          style={{ left: `${lanePosition(ngn, budget, reach)}%` }}
        />
      ))}
    </span>
  );
}
