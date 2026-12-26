import type { CSSProperties } from 'react';
import type { BoardCall } from '../../api/src/board/board-state';
import { lanePosition } from '../lib/lane';
import { freeInWords, nairaShort, priceOf } from '../lib/words';

const at = (position: number) => ({ '--at': position }) as CSSProperties;

/**
 * One landlord's price against the student's budget. The budget line and the
 * shaded side are drawn by the cell, so they run unbroken through every call.
 */
export function Lane({ call, budget, reach }: { call: BoardCall; budget: number; reach: number }) {
  const price = priceOf(call);
  if (!call.offer || price === null) return <div className="lane" />;

  const { askingPriceNgn: asking, finalPriceNgn: final } = call.offer;
  const position = lanePosition(price, budget, reach);
  const start = asking === null ? position : lanePosition(asking, budget, reach);
  const moved = asking !== null && final !== null && asking !== final;
  const agreed = final !== null;
  const kind = price > budget ? 'over' : call.problem ? 'late' : 'fits';
  const standing = !agreed ? 'asking' : kind === 'over' ? 'final' : 'agreed';
  const note = [standing, freeInWords(call, 'short')].filter(Boolean).join(', ');
  // Words stay on the price's own side, so the budget line never crosses them.
  const side = kind === 'over' ? 'lane-words lane-words-over' : 'lane-words';
  const inSide = kind === 'over' ? (position - 50) * 2 : position * 2;

  return (
    <div className={`lane lane-${kind}`}>
      {moved && (
        <>
          <span
            className="lane-trail"
            style={{
              left: `${Math.min(start, position)}%`,
              width: `${Math.abs(start - position)}%`,
            }}
          />
          <span className="lane-start" style={at(start)} />
        </>
      )}
      <span className={agreed ? 'lane-dot lane-dot-agreed' : 'lane-dot'} style={at(position)} />
      <span className={side}>
        <span className="lane-label" style={at(inSide)}>
          {moved && (
            <>
              <s>{nairaShort(asking)}</s> →{' '}
            </>
          )}
          <b>{nairaShort(price)}</b>
        </span>
        <span className="lane-note" style={at(inSide)}>
          {note}
        </span>
      </span>
    </div>
  );
}
