/**
 * Everything the public board shows about one search. Types only, because the
 * board app imports this file too. It carries no phone numbers and nothing the
 * student said beyond what they are looking for.
 */
export interface BoardAsk {
  area: string;
  roomType: string;
  budgetMaxNgn: number;
  /** YYYY-MM-DD */
  moveInBy: string;
}

export type SearchStatus =
  | 'INTAKE'
  | 'DIALING'
  | 'NEGOTIATING'
  | 'RANKING'
  | 'CALLING_BACK'
  | 'DONE'
  | 'FAILED';

export type CallStatus =
  | 'QUEUED'
  | 'RINGING'
  | 'IN_PROGRESS'
  | 'VOICEMAIL'
  | 'NO_ANSWER'
  | 'COMPLETED'
  | 'FAILED';

export interface BoardCall {
  id: string;
  landlord: string;
  simulated: boolean;
  area: string | null;
  roomType: string | null;
  status: CallStatus;
  medianLatencyMs: number | null;
  lines: Array<{ speaker: 'agent' | 'landlord'; text: string; interrupted: boolean }>;
  offer: {
    vacant: boolean | null;
    askingPriceNgn: number | null;
    finalPriceNgn: number | null;
    /** YYYY-MM-DD */
    moveInDate: string | null;
    conditions: string[];
  } | null;
  /** Why a finished call has no room to offer. Null while talking, and when it fits. */
  problem: string | null;
  /** 1 is offered to the student first. */
  rank: number | null;
  rankReason: string | null;
}

export interface BoardState {
  id: string;
  status: SearchStatus;
  /** Null until the student has said everything. */
  ask: BoardAsk | null;
  /** ISO times. The clock runs from the first to the second. */
  dialedAt: string | null;
  calledBackAt: string | null;
  /** The server's time, since a viewer's clock can be wrong. */
  now: string;
  calls: BoardCall[];
  callback: { status: CallStatus; attempt: number; medianLatencyMs: number | null } | null;
  inspection: { callId: string; landlord: string; time: string } | null;
}

export interface BoardSummary {
  id: string;
  status: SearchStatus;
  ask: BoardAsk;
  dialedAt: string;
  calls: number;
  /** What each landlord who finished a call is asking. */
  prices: Array<{ ngn: number; fits: boolean }>;
}
