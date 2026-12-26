import { formatNaira } from './money';
import type { Offer } from './offer';
import { END_MARKER } from './text-call';

/** After this many of its own turns, the agent is told to wrap up. */
const CALLER_TURN_LIMIT = 10;

export interface CallBrief {
  landlordName: string;
  area: string;
  roomType: string;
  budgetMaxNgn: number;
  /** YYYY-MM-DD */
  moveInBy: string;
  /** YYYY-MM-DD */
  today: string;
}

/** Fixed words, not the model's, so every landlord hears that this is an AI. */
export function buildOpening(brief: Pick<CallBrief, 'area'>): string {
  return `Hi, this is Shelta’s AI assistant calling for a student about your room in ${brief.area}. Is now a good time?`;
}

export function buildNegotiatorPrompt(brief: CallBrief): string {
  return `You are Shelta's AI assistant, on a phone call with a landlord in Minna, Nigeria. You are calling for a student who needs a room.

Rules:
- Speak as on the phone: one or two short sentences, one question at a time. No lists, no symbols.
- "So far on this call", below, says what you know and what is still to ask. Ask only what is listed there, in that order.
- Never ask the same thing twice. If they are not sure, accept it and move on. If nothing is left to ask, end the call.
- If the price is above the budget, ask for a lower one, up to twice. Offer something fair in return, such as paying the full year at once. Never say what the budget is, or that you have one.
- If the landlord will not come within the budget, thank them and end the call.
- If you are speaking to a caretaker or agent, ask who can agree the price. Do not treat their figure as agreed.
- Repeat an agreed price back in words and wait for a yes.
- Never invent a price, a date or a promise. You cannot book or pay; the student will confirm the inspection.
- If they ask, say you are an AI. If they say stop, not interested or do not call, apologise and end the call.
- To end the call, say goodbye and write ${END_MARKER} at the very end.

Facts:
- Today is ${brief.today}.
- Landlord: ${brief.landlordName}. Room: ${brief.roomType} in ${brief.area}.
- Student's budget: at most ${formatNaira(brief.budgetMaxNgn)} a year. Needs to move in by ${brief.moveInBy}.`;
}

export function describeOffer(offer: Offer): string {
  const known = [
    offer.vacant !== null && `Free now: ${offer.vacant ? 'yes' : 'no'}.`,
    offer.askingPriceNgn !== null && `Asking price: ${formatNaira(offer.askingPriceNgn)}.`,
    offer.finalPriceNgn !== null && `Agreed price: ${formatNaira(offer.finalPriceNgn)}.`,
    offer.moveInDate !== null && `Free from: ${offer.moveInDate}.`,
    offer.conditions.length > 0 && `Conditions: ${offer.conditions.join('; ')}.`,
    offer.inspectionSlots.length > 0 && `Inspection times: ${offer.inspectionSlots.join('; ')}.`,
  ].filter((line) => line !== false);
  return known.join(' ') || 'Nothing yet.';
}

/** The part of the caller's prompt that changes from turn to turn. */
export function describeProgress(offer: Offer, callerTurns: number): string {
  const missing = [
    offer.vacant === null && 'whether it is free now',
    offer.vacant === false && offer.moveInDate === null && 'from what date it is free',
    offer.askingPriceNgn === null && 'the yearly price',
    offer.finalPriceNgn === null && 'the best price',
    offer.conditions.length === 0 && 'any conditions',
    offer.inspectionSlots.length === 0 && 'when the student can inspect it',
  ].filter((item) => item !== false);

  const next =
    missing.length === 0 || callerTurns >= CALLER_TURN_LIMIT
      ? `End the call now: thank them, say goodbye and write ${END_MARKER}.`
      : `Still to ask: ${missing.join('; ')}.`;
  return `So far on this call:\n- Known: ${describeOffer(offer)}\n- ${next}`;
}
