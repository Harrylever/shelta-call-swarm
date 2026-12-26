import type { LlmClient } from '../llm/llm';
import { rankOffers, type RankableOffer } from './rank-offers';

const request = { area: 'Bosso', roomType: 'self-con' as const, budgetMaxNgn: 250_000, moveInBy: '2027-01-31' };
const offer = (id: string, partial: Partial<RankableOffer> = {}): RankableOffer => ({
  id,
  area: 'Bosso',
  roomType: 'self-con',
  vacant: true,
  askingPriceNgn: 240_000,
  finalPriceNgn: 240_000,
  moveInDate: null,
  conditions: [],
  ...partial,
});
const answers = (reply: unknown): LlmClient => ({
  async *stream() {
    throw new Error('not used');
  },
  json: () => (reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)),
});
const down = answers(new Error('429'));
const ids = async (offers: RankableOffer[], llm = down) =>
  (await rankOffers(llm, request, offers)).map((ranked) => ranked.id);

describe('rankOffers', () => {
  it('uses the model’s order and reasons', async () => {
    const llm = answers({
      ranking: [
        { option: 2, reason: 'Cheapest.' },
        { option: 1, reason: 'Close second.' },
      ],
    });
    expect(await rankOffers(llm, request, [offer('a'), offer('b')])).toEqual([
      { id: 'b', reason: 'Cheapest.' },
      { id: 'a', reason: 'Close second.' },
    ]);
  });

  it('keeps every option the model forgot, and drops ones it made up or repeated', async () => {
    const llm = answers({
      ranking: [
        { option: 9, reason: 'x' },
        { option: 2, reason: 'y' },
        { option: 2, reason: 'z' },
      ],
    });
    expect(await ids([offer('a'), offer('b')], llm)).toEqual(['b', 'a']);
  });

  it('keeps three at most', async () => {
    expect(await ids(['a', 'b', 'c', 'd'].map((id) => offer(id)))).toHaveLength(3);
  });

  it('never lets the model bring back a room that does not fit', async () => {
    const llm = answers({ ranking: [{ option: 2, reason: 'x' }, { option: 1, reason: 'y' }] });
    expect(await ids([offer('dear', { finalPriceNgn: 350_000 }), offer('fits')], llm)).toEqual(['fits']);
  });

  it('counts a room free by the move-in date as fitting, and a later one not', async () => {
    const free = (moveInDate: string) => ({ vacant: false, moveInDate });
    expect(await ids([offer('late', free('2027-02-01')), offer('ok', free('2027-01-31'))])).toEqual(['ok']);
  });

  it('goes by the asking price when none was agreed', async () => {
    expect(await ids([offer('a', { finalPriceNgn: null, askingPriceNgn: 260_000 }), offer('b')])).toEqual(['b']);
  });

  it('without the model, puts matching rooms first, then agreed prices, then cheaper ones', async () => {
    const offers = [
      offer('elsewhere', { area: 'Tunga', finalPriceNgn: 100_000 }),
      offer('not agreed', { finalPriceNgn: null, askingPriceNgn: 200_000 }),
      offer('agreed'),
    ];
    expect(await ids(offers)).toEqual(['agreed', 'not agreed', 'elsewhere']);
  });

  it('gives the closest rooms when none fits, saying what is wrong with each', async () => {
    const offers = [
      offer('late', { vacant: false, moveInDate: '2027-03-01' }),
      offer('dear', { finalPriceNgn: 300_000 }),
    ];
    const ranked = await rankOffers(down, request, offers);
    expect(ranked).toEqual([
      { id: 'late', reason: 'Not free until 1 March.' },
      { id: 'dear', reason: '50,000 naira over budget.' },
    ]);
  });

  it('leaves out rooms with no price or no date', async () => {
    const offers = [
      offer('no price', { finalPriceNgn: null, askingPriceNgn: null }),
      offer('full', { vacant: false }),
      offer('unknown', { vacant: null }),
    ];
    expect(await ids(offers)).toEqual([]);
  });
});
