import { emptyOffer, type Offer } from '../call/offer';
import { buildPersonaPrompt, findPersona, personas } from './personas';

const offer = (partial: Partial<Offer>): Offer => ({ ...emptyOffer(), ...partial });
const problems = (key: string, partial: Partial<Offer>) => findPersona(key).check(offer(partial));

describe('personas', () => {
  it('has the five landlords, each with its own key', () => {
    expect(personas.map((p) => p.key)).toEqual(['musa', 'okafor', 'danjuma', 'sule', 'bello']);
  });

  it.each(personas.map((p) => [p.key, p] as const))('%s has a prompt under about 600 tokens', (_k, p) => {
    expect(buildPersonaPrompt(p, '2027-01-11').length / 4).toBeLessThan(600);
  });

  it('names an unknown key', () => {
    expect(() => findPersona('nobody')).toThrow('Unknown persona "nobody"');
  });
});

describe('what a good call finds out', () => {
  it('musa comes down to 250k for a full year, and no lower', () => {
    const good = {
      vacant: true,
      askingPriceNgn: 280_000,
      finalPriceNgn: 250_000,
      conditions: ['full year upfront'],
      inspectionSlots: ['Saturday morning'],
    };
    expect(problems('musa', good)).toEqual([]);
    expect(problems('musa', { ...good, finalPriceNgn: 280_000 })).toHaveLength(1);
    expect(problems('musa', { ...good, finalPriceNgn: 200_000 })).toHaveLength(1);
    expect(problems('musa', { ...good, conditions: [] })).toHaveLength(1);
    expect(problems('musa', { ...good, inspectionSlots: [] })).toHaveLength(1);
  });

  it('okafor stays at 350k', () => {
    expect(problems('okafor', { vacant: true, askingPriceNgn: 350_000 })).toEqual([]);
    expect(
      problems('okafor', { vacant: true, askingPriceNgn: 350_000, finalPriceNgn: 250_000 }),
    ).toHaveLength(1);
  });

  it('danjuma’s room is only free from March', () => {
    expect(problems('danjuma', { vacant: false, askingPriceNgn: 220_000, moveInDate: '2027-03-01' })).toEqual([]);
    expect(
      problems('danjuma', { vacant: true, askingPriceNgn: 220_000, moveInDate: '2027-03-01' }),
    ).toHaveLength(1);
    expect(problems('danjuma', { vacant: false, askingPriceNgn: 220_000 })).toHaveLength(1);
  });

  it('sule cannot agree a price without the owner', () => {
    const good = { vacant: true, askingPriceNgn: 240_000, conditions: ['owner must approve'] };
    expect(problems('sule', good)).toEqual([]);
    expect(problems('sule', { ...good, finalPriceNgn: 220_000 })).toHaveLength(1);
  });

  it('bello has nothing now and a room from February', () => {
    expect(problems('bello', { vacant: false, moveInDate: '2027-02-01' })).toEqual([]);
    expect(problems('bello', { vacant: true, moveInDate: '2027-02-01' })).toHaveLength(1);
  });
});
