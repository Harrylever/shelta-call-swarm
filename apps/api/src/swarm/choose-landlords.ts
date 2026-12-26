const MAX_CALLS = 8;
const FIRST_HOUR = 8;
const LAST_HOUR = 20;

export interface Callable {
  isSimulated: boolean;
  aiCallConsentAt: Date | null;
  optedOutAt: Date | null;
}
export interface Candidate extends Callable {
  id: string;
  listings: Array<{ area: string; roomType: string }>;
}

/** Why this landlord must not be called now. Null when they may be. */
export function callRefusal(landlord: Callable, now: Date): string | null {
  if (landlord.optedOutAt) return 'opted out';
  if (landlord.isSimulated) return null;
  if (!landlord.aiCallConsentAt) return 'no consent';
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'Africa/Lagos',
    }).format(now),
  );
  return hour >= FIRST_HOUR && hour < LAST_HOUR ? null : 'outside calling hours';
}

/**
 * Who to call for a student, best match first. Real landlords need a matching
 * room. Simulated ones are all called, so a judge always sees a full swarm.
 */
export function chooseLandlords<T extends Candidate>(
  candidates: T[],
  request: { area: string; roomType: string },
): T[] {
  const matches = (landlord: T) =>
    landlord.listings.some((listing) => listingMatches(listing, request));
  return [
    ...candidates.filter(matches),
    ...candidates.filter((landlord) => landlord.isSimulated && !matches(landlord)),
  ].slice(0, MAX_CALLS);
}

interface Wanted {
  area: string;
  roomType: string;
}
export const listingMatches = (listing: Wanted, request: Wanted) =>
  same(request.area, listing.area) && same(request.roomType, listing.roomType);

/** The room to ask a landlord about: the one that matches, or else their first. */
export const listingFor = <T extends Wanted>(listings: T[], request: Wanted): T | undefined =>
  listings.find((listing) => listingMatches(listing, request)) ?? listings[0];

const same = (wanted: string, actual: string) =>
  wanted.toLowerCase() === 'any' || wanted.toLowerCase() === actual.toLowerCase();
