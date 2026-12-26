export const DIAL_QUEUE = 'dial';
export interface DialJob {
  callLegId: string;
}

/** What happens to a search after its landlord calls: `rank`, then `call-back`. */
export const SEARCH_QUEUE = 'search';
export type SearchJob = { searchId: string } | { callLegId: string };
