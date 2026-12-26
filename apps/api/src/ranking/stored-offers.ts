import type { Offer, SearchRequest } from '../generated/prisma/client';
import { isComplete, type CompleteRequest } from '../intake/request';
import type { RankableOffer } from './rank-offers';

/** What the student asked for. Throws while it is incomplete. */
export function requestOf(search: SearchRequest): CompleteRequest {
  const request = {
    area: search.area,
    roomType: search.roomType as CompleteRequest['roomType'] | null,
    budgetMaxNgn: search.budgetMaxNgn,
    moveInBy: isoDate(search.moveInBy),
  };
  if (!isComplete(request)) throw new Error(`Search ${search.id} is incomplete`);
  return request;
}

export const toRankable = (
  offer: Offer & { listing: { area: string; roomType: string } },
): RankableOffer => ({
  ...offer,
  area: offer.listing.area,
  roomType: offer.listing.roomType,
  moveInDate: isoDate(offer.moveInDate),
});

const isoDate = (date: Date | null) => date && date.toISOString().slice(0, 10);
