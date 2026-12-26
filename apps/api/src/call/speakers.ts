import type { LlmClient } from '../llm/llm';
import {
  buildNegotiatorPrompt,
  describeProgress,
  type CallBrief,
} from './negotiator';
import { factsSchema, type Offer } from './offer';
import type { Extractor, Speaker, Turn } from './text-call';

/** Short on purpose: a live turn has to start within about a second. */
const HISTORY_TURNS = 8;

export function llmSpeaker(
  llm: LlmClient,
  options: {
    self: Turn['speaker'];
    /** Given the whole call, so facts outlast the turns that are sent. */
    system: (offer: Offer, turns: readonly Turn[]) => string;
    temperature?: number;
    seed?: number;
  },
): Speaker {
  return (turns, offer, signal) =>
    llm.stream({
      messages: [
        { role: 'system', content: options.system(offer, turns) },
        ...turns
          // Cut off before a word was heard.
          .filter((turn) => turn.text)
          .slice(-HISTORY_TURNS)
          .map((turn) => ({
            role: turn.speaker === options.self ? ('assistant' as const) : ('user' as const),
            content: turn.text,
          })),
      ],
      temperature: options.temperature,
      seed: options.seed,
      signal,
    });
}

/** Shelta's side of a landlord call. */
export function llmCaller(llm: LlmClient, brief: CallBrief): Speaker {
  const prompt = buildNegotiatorPrompt(brief);
  return llmSpeaker(llm, {
    self: 'caller',
    system: (offer, turns) =>
      `${prompt}\n\n${describeProgress(
        offer,
        turns.filter((turn) => turn.speaker === 'caller').length,
      )}`,
    temperature: 0.3,
  });
}

/** Reads facts out of one landlord turn. */
export function llmExtractor(llm: LlmClient, today: string): Extractor {
  const system = `Read one exchange from a phone call about renting a room in Nigeria. Return JSON with only what the LANDLORD states in this turn. Leave out anything they do not state.

{
  "vacant": boolean, true if a student can move in now, false if not,
  "askingPriceNgn": integer, the yearly rent they ask, in naira,
  "finalPriceNgn": integer, a yearly rent they firmly accept. Leave out if they must ask someone else first,
  "moveInDate": "YYYY-MM-DD", the first day the room is free if it is not free now,
  "conditions": string[], short, e.g. "full year paid upfront" or "owner must approve the price". Only ones that mean something new next to KNOWN CONDITIONS. That the price is firm is not a condition,
  "inspectionSlots": string[], times they offer for a visit, in their words,
  "doNotCall": true, only if they ask never to be called again. Being busy or not interested is not that
}

Rent is spoken in thousands: "two-fifty" is 250000. A month alone means its first day. Today is ${today}.`;

  return async ({ caller, landlord }, offer) => {
    const reply = await llm.json({
      messages: [
        { role: 'system', content: system },
        {
          role: 'user',
          content: `KNOWN CONDITIONS: ${offer.conditions.join('; ') || 'none'}\nCALLER: ${caller}\nLANDLORD: ${landlord}`,
        },
      ],
      temperature: 0,
    });
    const facts = factsSchema.parse(reply);
    // Free from today or earlier is simply free now.
    if (facts.moveInDate && facts.moveInDate <= today) facts.moveInDate = null;
    return facts;
  };
}
