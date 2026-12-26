import { callRefusal, chooseLandlords, listingFor, type Candidate } from './choose-landlords';

const noonInLagos = new Date('2027-01-24T11:00:00Z');
const landlord = (id: string, partial: Partial<Candidate> = {}): Candidate => ({
  id,
  isSimulated: false,
  aiCallConsentAt: new Date('2027-01-01'),
  optedOutAt: null,
  listings: [{ area: 'Bosso', roomType: 'self-con' }],
  ...partial,
});
const request = { area: 'bosso', roomType: 'self-con' };
const ids = (candidates: Candidate[], wanted = request) =>
  chooseLandlords(candidates, wanted).map((c) => c.id);

describe('callRefusal', () => {
  it('allows a consenting landlord by day', () => {
    expect(callRefusal(landlord('a'), noonInLagos)).toBeNull();
  });
  it('refuses without a written yes', () => {
    expect(callRefusal(landlord('a', { aiCallConsentAt: null }), noonInLagos)).toBe('no consent');
  });
  it('refuses anyone who opted out, simulated or not', () => {
    const optedOutAt = new Date();
    expect(callRefusal(landlord('a', { optedOutAt }), noonInLagos)).toBe('opted out');
    expect(callRefusal(landlord('a', { optedOutAt, isSimulated: true }), noonInLagos)).toBe('opted out');
  });
  it.each([
    ['06:59Z is 7:59 AM', '2027-01-24T06:59:00Z', 'outside calling hours'],
    ['07:00Z is 8 AM', '2027-01-24T07:00:00Z', null],
    ['18:59Z is 7:59 PM', '2027-01-24T18:59:00Z', null],
    ['19:00Z is 8 PM', '2027-01-24T19:00:00Z', 'outside calling hours'],
  ])('keeps to 8 AM to 8 PM in Lagos: %s', (_name, at, expected) => {
    expect(callRefusal(landlord('a'), new Date(at))).toBe(expected);
  });
  it('lets simulated landlords be called at any hour, with no consent', () => {
    const simulated = landlord('a', { isSimulated: true, aiCallConsentAt: null });
    expect(callRefusal(simulated, new Date('2027-01-24T23:00:00Z'))).toBeNull();
  });
});

describe('chooseLandlords', () => {
  const flat = landlord('flat', { listings: [{ area: 'Bosso', roomType: 'flat' }] });
  const tunga = landlord('tunga', { listings: [{ area: 'Tunga', roomType: 'self-con' }] });

  it('keeps real landlords with a matching room', () => {
    expect(ids([flat, tunga, landlord('match')])).toEqual(['match']);
  });
  it('takes any room type, or any area, when the student does not mind', () => {
    expect(ids([flat, tunga], { area: 'Bosso', roomType: 'any' })).toEqual(['flat']);
    expect(ids([flat, tunga], { area: 'any', roomType: 'self-con' })).toEqual(['tunga']);
  });
  it('calls every simulated landlord, the matching ones first', () => {
    const simulated = [flat, tunga, landlord('match')].map((c) => ({ ...c, isSimulated: true }));
    expect(ids(simulated)).toEqual(['match', 'flat', 'tunga']);
  });
  it('stops at eight', () => {
    expect(ids(Array.from({ length: 12 }, (_, i) => landlord(`l${i}`)))).toHaveLength(8);
  });
});

describe('listingFor', () => {
  const listings = [
    { area: 'Tunga', roomType: 'single room' },
    { area: 'Bosso', roomType: 'self-con' },
  ];
  it('asks a landlord about the room that matches', () => {
    expect(listingFor(listings, { area: 'bosso', roomType: 'any' })).toBe(listings[1]);
  });
  it('falls back to their first room', () => {
    expect(listingFor(listings, { area: 'Chanchaga', roomType: 'any' })).toBe(listings[0]);
  });
});
