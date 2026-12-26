import { buildNegotiatorPrompt, buildOpening, describeOffer } from './negotiator';
import { emptyOffer } from './offer';

const brief = {
  landlordName: 'Alhaji Musa',
  area: 'Bosso',
  roomType: 'self-con',
  budgetMaxNgn: 250_000,
  moveInBy: '2027-01-31',
  today: '2027-01-11',
};

describe('buildOpening', () => {
  it('says it is an AI, why it calls, and asks if now is a good time', () => {
    expect(buildOpening(brief)).toBe(
      'Hi, this is Shelta’s AI assistant calling for a student about your room in Bosso. Is now a good time?',
    );
  });
});

describe('buildNegotiatorPrompt', () => {
  const prompt = buildNegotiatorPrompt(brief);

  it('holds the student’s limits', () => {
    expect(prompt).toContain('250,000');
    expect(prompt).toContain('2027-01-31');
    expect(prompt).toContain('2027-01-11');
  });

  it('stays under about 600 tokens', () => {
    expect(prompt.length / 4).toBeLessThan(600);
  });
});

describe('describeOffer', () => {
  it('lists only what the landlord has said', () => {
    expect(describeOffer(emptyOffer())).toBe('Nothing yet.');
    expect(describeOffer({ ...emptyOffer(), vacant: true, askingPriceNgn: 280_000 })).toBe(
      'Free now: yes. Asking price: ₦280,000.',
    );
  });
});
