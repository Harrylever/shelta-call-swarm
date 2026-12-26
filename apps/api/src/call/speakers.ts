import type { LlmClient } from '../llm/llm';
import { factsSchema, type Exchange, type Facts, type Offer } from './offer';
import type { Speaker, Turn } from './text-call';

/** Short on purpose: a live turn has to start within about a second. */
const HISTORY_TURNS = 8;

export function llmSpeaker(
  llm: LlmClient,
  options: {
    self: Turn['speaker'];
    /** Given the offer so far, so facts outlast the turns that are sent. */
    system: (offer: Offer) => string;
    temperature?: number;
    seed?: number;
  },
): Speaker {
  return (turns, offer) =>
    llm.stream({
      messages: [
        { role: 'system', content: options.system(offer) },
        ...turns.slice(-HISTORY_TURNS).map((turn) => ({
          role: turn.speaker === options.self ? ('assistant' as const) : ('user' as const),
          content: turn.text,
        })),
      ],
      temperature: options.temperature,
      seed: options.seed,
    });
}

/** Reads facts out of one landlord turn. */
export function llmExtractor(
  llm: LlmClient,
  today: string,
): (exchange: Exchange) => Promise<Facts> {
  const system = `Read one exchange from a phone call about renting a room in Nigeria. Return JSON with only what the LANDLORD states in this turn. Leave out anything they do not state.

{
  "vacant": boolean, true if a student can move in now, false if not,
  "askingPriceNgn": integer, the yearly rent they ask, in naira,
  "finalPriceNgn": integer, a yearly rent they firmly accept. Leave out if they must ask someone else first,
  "moveInDate": "YYYY-MM-DD", the first day the room is free if it is not free now,
  "conditions": string[], short, e.g. "full year paid upfront" or "owner must approve the price",
  "inspectionSlots": string[], times they offer for a visit, in their words
}

Rent is spoken in thousands: "two-fifty" is 250000. A month alone means its first day. Today is ${today}.`;

  return async ({ caller, landlord }) =>
    factsSchema.parse(
      await llm.json({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: `CALLER: ${caller}\nLANDLORD: ${landlord}` },
        ],
        temperature: 0,
      }),
    );
}
