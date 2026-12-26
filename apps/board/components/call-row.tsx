'use client';

import { useState } from 'react';
import type { BoardCall } from '../../api/src/board/board-state';
import { capital, outcome, seconds } from '../lib/words';
import { Lane } from './lane';

const ENDED = new Set(['COMPLETED', 'VOICEMAIL', 'NO_ANSWER', 'FAILED']);

export function CallRow({ call, budget, reach }: { call: BoardCall; budget: number; reach: number }) {
  const [open, setOpen] = useState(false);
  const room = [call.roomType && capital(call.roomType), call.area].filter(Boolean).join(', ');
  const out = ENDED.has(call.status) && (call.status !== 'COMPLETED' || call.problem !== null);
  const last = call.lines.at(-1);
  const shown = open ? call.lines : call.lines.slice(-2);
  const transcriptId = `lines-${call.id}`;

  return (
    <li className={`call call-${call.status.toLowerCase()} ${out ? 'call-out' : ''}`}>
      <div className="who">
        <h3>{call.landlord}</h3>
        <p>{room}</p>
        <p className="status">
          <i aria-hidden="true" />
          {outcome(call)}
        </p>
      </div>

      <div className={`talk ${last?.interrupted ? 'talk-cut' : ''}`}>
        <div id={transcriptId} className={open ? 'lines lines-all' : 'lines'} tabIndex={open ? 0 : undefined}>
          {shown.map((line, i) => (
            <p
              key={open ? i : call.lines.length - shown.length + i}
              className={`line line-${line.speaker}`}
            >
              <span>{line.speaker === 'agent' ? 'AI' : 'Landlord'}</span>
              <q>
                {line.text}
                {line.interrupted && <em> (cut off)</em>}
              </q>
            </p>
          ))}
        </div>
        {call.lines.length > 2 && (
          <p className="talk-foot">
            <button aria-expanded={open} aria-controls={transcriptId} onClick={() => setOpen(!open)}>
              {open ? 'Show less' : `Read all ${call.lines.length} lines`}
            </button>
            {call.medianLatencyMs !== null && (
              <span title="Median time from the landlord finishing to the AI’s first word">
                AI answers in {seconds(call.medianLatencyMs)}
              </span>
            )}
          </p>
        )}
      </div>

      <Lane call={call} budget={budget} reach={reach} />
    </li>
  );
}
