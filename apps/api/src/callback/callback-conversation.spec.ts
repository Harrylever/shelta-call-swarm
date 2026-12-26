import { CallbackConversation, callbackOpening, type RoomOption } from './callback-conversation';
import type { CallbackFacts } from './callback-conversation';

const musa: RoomOption = {
  offerId: 'o1',
  landlordName: 'Alhaji Musa',
  area: 'Gidan Kwano',
  roomType: 'self-con',
  priceNgn: 250_000,
  priceAgreed: true,
  freeFrom: null,
  conditions: ['full year paid upfront'],
  inspectionSlots: ['Saturday morning', 'Sunday after 2pm'],
  fits: true,
};
const sule: RoomOption = {
  ...musa,
  offerId: 'o2',
  landlordName: 'Caretaker Sule',
  area: 'Bosso',
  priceNgn: 240_000,
  priceAgreed: false,
  freeFrom: '2027-02-01',
  conditions: [],
  inspectionSlots: [],
};

describe('callbackOpening', () => {
  it('reads each room from what the landlord said', () => {
    expect(callbackOpening([musa, sule], 5)).toBe(
      'Hi, this is Shelta’s AI assistant, calling you back about your room. I spoke to 5 landlords, and these are the best for you. ' +
        'Option 1: a self-con in Gidan Kwano, with Alhaji Musa. 250,000 naira a year, free now. The landlord’s terms: full year paid upfront. Times to see it: Saturday morning, or Sunday after 2pm. ' +
        'Option 2: a self-con in Bosso, with Caretaker Sule. The asking price is 240,000 naira a year, not agreed yet, free from 1 February. ' +
        'Which one would you like to inspect?',
    );
  });

  it('is plain about it when nothing fits', () => {
    const opening = callbackOpening([{ ...musa, fits: false }], 1);
    expect(opening).toContain('I spoke to 1 landlord. Nothing fits everything you asked for, but this is the closest.');
    expect(opening).toContain('Would you like to inspect it?');
  });
});

describe('CallbackConversation', () => {
  function setUp(facts: Record<string, CallbackFacts>) {
    const said: string[] = [];
    const confirm = jest.fn(() => Promise.resolve('Requested. Goodbye.'));
    const conversation = new CallbackConversation({
      options: [musa, sule],
      landlordsSpokenTo: 5,
      model: {
        async *reply() {
          yield 'When would you like to see it?';
        },
        extract: ({ student }) => Promise.resolve(facts[student] ?? {}),
      },
      say: (text) => said.push(text),
      confirm,
    });
    return { conversation, confirm, lastSaid: () => said.at(-1) || said.at(-2) };
  }

  it('requests an inspection only after reading back the room and the time', async () => {
    const { conversation, confirm, lastSaid } = setUp({
      'the first one': { option: 1 },
      'Saturday morning': { time: 'Saturday morning' },
      yes: { agreed: true },
    });
    await conversation.hear('the first one');
    expect(lastSaid()).toBe('When would you like to see it?');
    await conversation.hear('Saturday morning');
    expect(lastSaid()).toBe(
      'So, I will ask Alhaji Musa for an inspection of the self-con in Gidan Kwano, Saturday morning. Shall I go ahead?',
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(await conversation.hear('yes')).toBe('confirmed');
    expect(confirm).toHaveBeenCalledWith({ option: 1, time: 'Saturday morning' });
  });

  it('forgets the time when the student switches rooms', async () => {
    const { conversation } = setUp({
      a: { option: 1, time: 'Saturday morning' },
      b: { option: 2 },
      c: { option: 1, time: 'Sunday after 2pm' },
    });
    await conversation.hear('a');
    await conversation.hear('b');
    expect(conversation.state).toEqual({ option: 2, time: null });
    await conversation.hear('c');
    expect(conversation.state).toEqual({ option: 1, time: 'Sunday after 2pm' });
  });

  it('ignores an option that was not offered, and a time that is not one', async () => {
    const { conversation } = setUp({ a: { option: 7, time: 'whenever' } });
    await conversation.hear('a');
    expect(conversation.state).toEqual({ option: null, time: null });
  });
});
