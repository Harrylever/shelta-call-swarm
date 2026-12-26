import { z } from 'zod';
import { extractNairaAmounts } from './money';

/** What a landlord has said about a room so far. Null means not said. */
export interface Offer {
  /** Free to move into now. */
  vacant: boolean | null;
  askingPriceNgn: number | null;
  finalPriceNgn: number | null;
  /** YYYY-MM-DD */
  moveInDate: string | null;
  conditions: string[];
  inspectionSlots: string[];
}

/** What one landlord turn added, as the model reads it. */
export const factsSchema = z.object({
  vacant: z.boolean().nullish(),
  askingPriceNgn: z.number().int().nonnegative().nullish(),
  finalPriceNgn: z.number().int().nonnegative().nullish(),
  moveInDate: z.iso.date().nullish(),
  conditions: z.array(z.string()).nullish(),
  inspectionSlots: z.array(z.string()).nullish(),
  doNotCall: z.boolean().nullish(),
});
export type Facts = z.infer<typeof factsSchema>;

/** A landlord turn and the caller turn it answers. */
export interface Exchange {
  caller: string;
  landlord: string;
}

export const emptyOffer = (): Offer => ({
  vacant: null,
  askingPriceNgn: null,
  finalPriceNgn: null,
  moveInDate: null,
  conditions: [],
  inspectionSlots: [],
});

const YES = /\b(yes|yeah|yep|ok|okay|agreed?|correct|deal|fine|sure|alright|no problem|no wahala)\b/;
const NO = /\b(no|not|never|cannot|can[’']?t|won[’']?t|don[’']?t)\b/;

function agrees(text: string): boolean {
  const said = text.toLowerCase();
  return YES.test(said) && !NO.test(said.replaceAll(/no (problem|wahala)/g, ''));
}

/** The amounts someone said in an answer, plus those in the question if they plainly agreed. */
export function amountsSettled(question: string, answer: string): Set<number> {
  return new Set([
    ...extractNairaAmounts(answer),
    ...(agrees(answer) ? extractNairaAmounts(question) : []),
  ]);
}

/** An inspection time has to name a day, a part of one, or an hour. */
export const namesATime = (text: string) => NAMES_A_TIME.test(text);
const NAMES_A_TIME = /day|morning|afternoon|evening|tomorrow|weekend|\d|\bnoon\b/i;

/**
 * Adds one turn's facts to the offer. The model reads the turn, but a price
 * only counts if the landlord said it or plainly agreed to the caller's, and
 * a room with a later move-in date is never free now.
 */
export function applyFacts(offer: Offer, facts: Facts, exchange: Exchange): Offer {
  const said = amountsSettled(exchange.caller, exchange.landlord);
  const heard = (price: number | null | undefined) =>
    price != null && said.has(price) ? price : null;

  const moveInDate = facts.moveInDate ?? offer.moveInDate;

  return {
    vacant: moveInDate === null ? (facts.vacant ?? offer.vacant) : false,
    askingPriceNgn: offer.askingPriceNgn ?? heard(facts.askingPriceNgn),
    finalPriceNgn: heard(facts.finalPriceNgn) ?? offer.finalPriceNgn,
    moveInDate,
    conditions: addNew(offer.conditions, facts.conditions),
    inspectionSlots: addNew(
      offer.inspectionSlots,
      facts.inspectionSlots?.filter((slot) => NAMES_A_TIME.test(slot)),
    ),
  };
}

function addNew(known: string[], added: string[] | null | undefined): string[] {
  const result = [...known];
  for (const item of added ?? []) {
    if (!result.some((k) => k.toLowerCase() === item.toLowerCase())) result.push(item);
  }
  return result;
}
