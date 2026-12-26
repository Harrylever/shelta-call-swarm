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
      vacant: false,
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

describe('applyFacts on when the room is free', () => {
  const turn = { caller: '', landlord: '' };

  it('takes a room with a later move-in date as not free now', () => {
    const offer = applyFacts(emptyOffer(), facts({ moveInDate: '2027-03-01' }), turn);
    expect(offer.vacant).toBe(false);
  });

  it('keeps it so when a later “yes” is misread as free now', () => {
    const known = { ...emptyOffer(), vacant: false, moveInDate: '2027-03-01' };
    expect(applyFacts(known, facts({ vacant: true }), turn).vacant).toBe(false);
  });
});

describe('applyFacts on inspection times', () => {
  it.each(['any day', 'Saturday morning', 'weekdays after 4pm', 'tomorrow by 10'])('keeps “%s”', (slot) => {
    const offer = applyFacts(emptyOffer(), facts({ inspectionSlots: [slot] }), { caller: '', landlord: '' });
    expect(offer.inspectionSlots).toEqual([slot]);
  });

  it('drops an invitation that names no time', () => {
    const offer = applyFacts(emptyOffer(), facts({ inspectionSlots: ['He can come and see it'] }), {
      caller: '',
      landlord: '',
    });
    expect(offer.inspectionSlots).toEqual([]);
  });
});

describe('factsSchema', () => {
  it('takes a price of 0 as not said, as some models write it', () => {
    const offer = applyFacts(emptyOffer(), facts({ vacant: true, askingPriceNgn: 0 }), {
      caller: '',
      landlord: 'It is free.',
    });
    expect(offer).toMatchObject({ vacant: true, askingPriceNgn: null });
  });

  it('refuses a move-in date that is not a calendar date', () => {
    expect(factsSchema.safeParse({ moveInDate: 'March' }).success).toBe(false);
    expect(factsSchema.safeParse({ moveInDate: '2027-03-01' }).success).toBe(true);
  });
});
