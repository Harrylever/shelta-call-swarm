import type { CallBrief } from '../call/negotiator';
import type { Prisma } from '../generated/prisma/client';
import { requestOf } from '../ranking/stored-offers';
import { listingFor } from './choose-landlords';
import { lagosDate } from './lagos-date';

export type DialLeg = Prisma.CallLegGetPayload<{
  include: { searchRequest: true; landlord: { include: { listings: true } } };
}>;

/** Who a leg calls, about which of their rooms, and what the caller is told. */
export function briefFor({ landlord, searchRequest }: DialLeg) {
  const request = requestOf(searchRequest);
  const listing = landlord && listingFor(landlord.listings, request);
  if (!listing) throw new Error('This leg has no landlord with a room');
  const brief: CallBrief = {
    landlordName: landlord.name,
    area: listing.area,
    roomType: listing.roomType,
    budgetMaxNgn: request.budgetMaxNgn,
    moveInBy: request.moveInBy,
    today: lagosDate(new Date()),
  };
  return { landlord, listing, brief };
}
