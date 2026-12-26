import type { BoardAsk, BoardCall, CallStatus } from '../../api/src/board/board-state';

export const naira = (amount: number) => `₦${amount.toLocaleString('en-NG')}`;
/** ₦250k, for tight places. */
export const nairaShort = (amount: number) =>
  amount % 1_000 === 0 ? `₦${amount / 1_000}k` : naira(amount);

export function askInWords(ask: BoardAsk): string {
  const room = ask.roomType === 'any' ? 'any room' : ask.roomType;
  const area = ask.area.toLowerCase() === 'any' ? 'Minna' : ask.area;
  return `${capital(room)} in ${area}, up to ${naira(ask.budgetMaxNgn)} a year`;
}

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "31 January", from YYYY-MM-DD. */
export const day = (date: string, month: 'long' | 'short' = 'long') =>
  new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month, timeZone: 'UTC' });

export function clock(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1_000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export const seconds = (milliseconds: number) => `${(milliseconds / 1_000).toFixed(1)} s`;

export function tally(calls: Array<{ status: CallStatus }>) {
  const count = (...statuses: CallStatus[]) =>
    calls.filter((call) => statuses.includes(call.status)).length;
  const dialling = count('QUEUED', 'RINGING');
  const talking = count('IN_PROGRESS');
  return { dialling, talking, done: calls.length - dialling - talking };
}

const STATUS: Record<CallStatus, string> = {
  QUEUED: 'Next to dial',
  RINGING: 'Ringing',
  IN_PROGRESS: 'Talking',
  VOICEMAIL: 'Voicemail',
  NO_ANSWER: 'No answer',
  COMPLETED: 'Fits',
  FAILED: 'Call failed',
};

/** What a call is doing, or how it turned out. */
export const outcome = (call: BoardCall) =>
  call.problem ? call.problem.replace(/\.$/, '') : STATUS[call.status];

export const priceOf = (call: BoardCall) =>
  call.offer?.finalPriceNgn ?? call.offer?.askingPriceNgn ?? null;

/** When the room is free, once the landlord has said. */
export function freeInWords(call: BoardCall, month?: 'short'): string | null {
  if (call.offer?.vacant) return 'free now';
  return call.offer?.moveInDate ? `${month ? 'from' : 'free from'} ${day(call.offer.moveInDate, month)}` : null;
}
