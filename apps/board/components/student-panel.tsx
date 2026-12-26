import type { BoardState } from '../../api/src/board/board-state';
import { capital, freeInWords, nairaShort, priceOf, tally } from '../lib/words';

/** The student's side: what they will be told, the call back to them, and the visit. */
export function StudentPanel({ state }: { state: BoardState }) {
  const ranked = state.calls
    .filter((call) => call.rank !== null)
    .sort((a, b) => a.rank! - b.rank!);
  const fits = ranked.some((call) => call.problem === null);

  return (
    <aside className={`student ${ranked.length ? 'student-ready' : ''}`} aria-live="polite">
      <h2>{heading(state, ranked.length, fits)}</h2>
      {ranked.length === 0 && <p>{waiting(state)}</p>}
      {ranked.length > 0 && (
        <ol>
          {ranked.map((call) => (
            <li key={call.id} className={call.id === state.inspection?.callId ? 'chosen' : ''}>
              <p className="price">
                {nairaShort(priceOf(call)!)}
                <span>{call.offer?.finalPriceNgn === null ? 'asking' : 'agreed'}</span>
              </p>
              <p>
                {capital(call.roomType ?? 'room')} in {call.area}, {freeInWords(call)}. With{' '}
                {call.landlord}.
              </p>
              {call.rankReason && <p className="reason">{call.rankReason}</p>}
            </li>
          ))}
        </ol>
      )}
      <CallbackLine state={state} />
    </aside>
  );
}

function heading(state: BoardState, options: number, fits: boolean): string {
  if (state.inspection) return 'A visit is requested';
  if (options > 0) return fits ? 'Rooms for the student' : 'Nothing fits, so the closest';
  if (state.status === 'RANKING') return 'Comparing the rooms';
  if (state.callback) return 'No room to offer';
  return 'The call back';
}

function waiting(state: BoardState): string {
  if (state.status === 'RANKING') return 'Every room that fits is being put in order.';
  if (state.callback) return 'No landlord had a room with a price and a date.';
  const { done } = tally(state.calls);
  return `${done} of ${state.calls.length} calls are over. When they all are, the best rooms land here and the student’s phone rings.`;
}

function CallbackLine({ state }: { state: BoardState }) {
  const { callback, inspection } = state;
  if (inspection) {
    return (
      <p className="next">
        <b>{capital(inspection.time)}</b> with {inspection.landlord}. Not booked until the landlord
        confirms.
      </p>
    );
  }
  if (!callback) return null;
  const again = callback.attempt > 1 ? ' again' : '';
  const line = {
    QUEUED: callback.attempt > 1 ? 'No answer. Trying once more shortly.' : 'Calling the student.',
    RINGING: `Ringing the student${again}.`,
    IN_PROGRESS: 'On the phone with the student now.',
    VOICEMAIL: 'Reached the student’s voicemail.',
    NO_ANSWER: 'The student did not pick up.',
    COMPLETED: 'The student has been told.',
    FAILED: 'The student could not be reached.',
  }[callback.status];
  return <p className="next">{line}</p>;
}
