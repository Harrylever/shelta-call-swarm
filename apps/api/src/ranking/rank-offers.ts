import { z } from 'zod';
import type { CompleteRequest } from '../intake/request';
import type { LlmClient } from '../llm/llm';
import { spokenDate } from '../spoken-date';
import { listingMatches } from '../swarm/choose-landlords';

const MAX_OPTIONS = 3;

export interface RankableOffer {
  id: string;
  area: string;
  roomType: string;
  /** Free to move into now. */
  vacant: boolean | null;
  askingPriceNgn: number | null;
  finalPriceNgn: number | null;
  /** YYYY-MM-DD */
  moveInDate: string | null;
  conditions: string[];
}
export interface RankedOffer {
  id: string;
  /** For the live board. Written by a model, so it is never read to the student. */
  reason: string;
}
type RankRequest = Omit<CompleteRequest, 'roomType'> & { roomType: string };

const replySchema = z.object({
  ranking: z.array(z.object({ option: z.number(), reason: z.string() })),
});

const RULES = `You rank rooms for a student in Minna, Nigeria. Every room here is within the budget and free in time.

Put the room the student should see first at the top. Weigh, in this order: the area and room type they asked for, the yearly rent, then terms that cost money or limit the student. A price marked "asking" may still change, so prefer an agreed one that is close.

Return JSON: {"ranking": [{"option": number, "reason": string}]}, with every option once. A reason is one short sentence using only the facts given, with prices written like ₦240k.`;

export const priceOf = (offer: Pick<RankableOffer, 'askingPriceNgn' | 'finalPriceNgn'>) =>
  offer.finalPriceNgn ?? offer.askingPriceNgn;

/** What a landlord never made clear. Null when there is enough to offer the room. */
export function missingFrom(offer: RankableOffer): string | null {
  if (priceOf(offer) === null) return 'No price given.';
  return offer.vacant || offer.moveInDate ? null : 'No date given.';
}

/** What stops a room from fitting. Null when it fits. */
export function misfit(offer: RankableOffer, request: RankRequest): string | null {
  const over = (priceOf(offer) ?? Infinity) - request.budgetMaxNgn;
  if (over > 0) return `${over.toLocaleString('en-NG')} naira over budget.`;
  if (!offer.vacant && (offer.moveInDate ?? '9999') > request.moveInBy) {
    return `Not free until ${offer.moveInDate ? spokenDate(offer.moveInDate) : 'later'}.`;
  }
  return null;
}

/**
 * The rooms to offer the student, best first, three at most. Code decides what
 * fits and the model only orders those, so it cannot offer a room that does
 * not. With no fitting room, the closest ones are given instead.
 */
export async function rankOffers(
  llm: LlmClient,
  request: RankRequest,
  offers: RankableOffer[],
  onError?: (error: unknown) => void,
): Promise<RankedOffer[]> {
  const elsewhere = (offer: RankableOffer) => Number(!listingMatches(offer, request));
  const notAgreed = (offer: RankableOffer) => Number(offer.finalPriceNgn === null);
  const usable = offers
    .filter((offer) => missingFrom(offer) === null)
    .sort(
      (a, b) =>
        elsewhere(a) - elsewhere(b) ||
        notAgreed(a) - notAgreed(b) ||
        priceOf(a)! - priceOf(b)!,
    );

  const fitting = usable.filter((offer) => misfit(offer, request) === null);
  if (fitting.length === 0) {
    return usable
      .slice(0, MAX_OPTIONS)
      .map((offer) => ({ id: offer.id, reason: misfit(offer, request)! }));
  }

  const ranked = new Map<string, string>();
  if (fitting.length > 1) {
    try {
      // Numbered as they came in, so the model is not told our own order.
      const listed = offers.filter((offer) => fitting.includes(offer));
      for (const { option, reason } of await askModel(llm, request, listed)) {
        const id = listed[option - 1]?.id;
        if (id && !ranked.has(id)) ranked.set(id, reason);
      }
    } catch (error) {
      onError?.(error);
    }
  }
  for (const { id } of fitting) {
    if (!ranked.has(id)) ranked.set(id, 'Within your budget, and free in time.');
  }
  return [...ranked].slice(0, MAX_OPTIONS).map(([id, reason]) => ({ id, reason }));
}

async function askModel(llm: LlmClient, request: RankRequest, offers: RankableOffer[]) {
  const options = offers.map((offer, i) => ({
    option: i + 1,
    area: offer.area,
    roomType: offer.roomType,
    rentNgn: priceOf(offer),
    price: offer.finalPriceNgn === null ? 'asking' : 'agreed',
    free: offer.vacant ? 'now' : offer.moveInDate,
    terms: offer.conditions,
  }));
  const reply = await llm.json({
    messages: [
      { role: 'system', content: RULES },
      { role: 'user', content: JSON.stringify({ student: request, options }) },
    ],
    temperature: 0,
  });
  return replySchema.parse(reply).ranking;
}
