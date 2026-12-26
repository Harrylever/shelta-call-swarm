import { applyFacts, emptyOffer, factsSchema } from './offer';

const facts = (partial: object) => factsSchema.parse(partial);

describe('applyFacts', () => {
  it('records a price the landlord said', () => {
    const offer = applyFacts(emptyOffer(), facts({ askingPriceNgn: 280_000 }), {
      caller: 'How much is it?',
      landlord: 'It is two hundred and eighty thousand.',
    });
    expect(offer.askingPriceNgn).toBe(280_000);
  });

  it('drops a price nobody said', () => {
    const offer = applyFacts(emptyOffer(), facts({ finalPriceNgn: 200_000 }), {
      caller: 'Can you reduce it?',
      landlord: 'I can do 250k.',
    });
    expect(offer.finalPriceNgn).toBeNull();
  });

  it('records the caller’s price once the landlord agrees to it', () => {
    const offer = applyFacts(emptyOffer(), facts({ finalPriceNgn: 250_000 }), {
      caller: 'Would you take 250 thousand?',
      landlord: 'Okay, no problem.',
    });
    expect(offer.finalPriceNgn).toBe(250_000);
  });

  it.each(['No, I cannot take that.', 'Yes I hear you, but I can’t do that.', 'Hmm, let me think.'])(
    'does not take the caller’s price as agreed on “%s”',
    (landlord) => {
      const offer = applyFacts(emptyOffer(), facts({ finalPriceNgn: 250_000 }), {
        caller: 'Would you take 250 thousand?',
        landlord,
      });
      expect(offer.finalPriceNgn).toBeNull();
    },
  );

  it('keeps the first asking price when a lower one comes later', () => {
    const first = applyFacts(emptyOffer(), facts({ askingPriceNgn: 280_000 }), {
      caller: '',
      landlord: '280k',
    });
    const second = applyFacts(first, facts({ askingPriceNgn: 250_000, finalPriceNgn: 250_000 }), {
      caller: '',
      landlord: 'Fine, 250k',
    });
    expect(second).toMatchObject({ askingPriceNgn: 280_000, finalPriceNgn: 250_000 });
  });

  it('keeps what is known when a turn says nothing new', () => {
    const known = {
      ...emptyOffer(),
      vacant: true,
      moveInDate: '2027-02-01',
      conditions: ['full year paid upfront'],
    };
    expect(applyFacts(known, facts({}), { caller: '', landlord: 'Okay.' })).toEqual(known);
  });

  it('adds conditions and slots without repeating them', () => {
    const known = { ...emptyOffer(), conditions: ['no pets'], inspectionSlots: ['Saturday 10am'] };
    const offer = applyFacts(
      known,
      facts({ conditions: ['No pets', 'full year upfront'], inspectionSlots: ['Sunday 2pm'] }),
      { caller: '', landlord: '' },
    );
    expect(offer.conditions).toEqual(['no pets', 'full year upfront']);
    expect(offer.inspectionSlots).toEqual(['Saturday 10am', 'Sunday 2pm']);
  });
});

describe('factsSchema', () => {
  it('refuses a move-in date that is not a calendar date', () => {
    expect(factsSchema.safeParse({ moveInDate: 'March' }).success).toBe(false);
    expect(factsSchema.safeParse({ moveInDate: '2027-03-01' }).success).toBe(true);
  });
});
