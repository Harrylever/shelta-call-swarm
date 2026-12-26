import type { Facts } from '../call/offer';

/** One landlord reply, the facts in it, and what the caller says next. */
export interface RecordedExchange {
  landlord: string;
  facts: Facts;
  caller: string;
}

/**
 * Hand-written calls for `pnpm sim --offline`. They go through the real call
 * loop and price checks. They say nothing about how well a model negotiates.
 */
export const recordings: Record<string, RecordedExchange[]> = {
  musa: [
    {
      landlord: 'Ah, good afternoon! Yes, yes, I am at home. How is the student?',
      facts: {},
      caller: 'They are well, thank you. Is the self-con free now?',
    },
    {
      landlord: 'It is free. It is a very fine room, two hundred and eighty thousand for the year.',
      facts: { vacant: true, askingPriceNgn: 280_000 },
      caller: 'If they pay the full year at once, would you take two hundred and fifty thousand?',
    },
    {
      landlord: 'Hmm. If it is the full year at once, okay, no problem.',
      facts: { finalPriceNgn: 250_000, conditions: ['full year paid upfront'] },
      caller: 'Thank you. When can the student come and see it?',
    },
    {
      landlord: 'Saturday morning is good, or Sunday after two.',
      facts: { inspectionSlots: ['Saturday morning', 'Sunday after two'] },
      caller: 'I will pass that on. Goodbye, Alhaji. <END>',
    },
  ],
  okafor: [
    { landlord: 'Yes, go on.', facts: {}, caller: 'Is the room and parlour free now, and how much is it?' },
    {
      landlord: 'It is free. Three hundred and fifty thousand a year.',
      facts: { vacant: true, askingPriceNgn: 350_000 },
      caller: 'Could you come down to three hundred if they pay the full year at once?',
    },
    {
      landlord: 'No. The price is the price.',
      facts: {},
      caller: 'I understand. That is more than the student can pay. Thank you, goodbye. <END>',
    },
  ],
  danjuma: [
    { landlord: 'Yes, talk to me.', facts: {}, caller: 'How much is the self-con for a year?' },
    {
      landlord: 'Two-twenty.',
      facts: { askingPriceNgn: 220_000 },
      caller: 'Thank you. And when can the student move in?',
    },
    {
      landlord: 'Ah, somebody is there now. From first of March.',
      facts: { vacant: false, moveInDate: '2027-03-01' },
      caller: 'They need it sooner, but I will let them know. Goodbye. <END>',
    },
  ],
  sule: [
    {
      landlord: 'Shelta? My brother uses that one! Which room, the one at the back?',
      facts: {},
      caller: 'The self-con in Bosso. Is it free now, and how much is it?',
    },
    {
      landlord: 'It is free. Oga is asking two hundred and forty thousand. This sun is too much today!',
      facts: { vacant: true, askingPriceNgn: 240_000 },
      caller: 'Would you agree two hundred and twenty thousand?',
    },
    {
      landlord: 'Me? I am only the caretaker. I must check with oga first.',
      facts: { conditions: ['owner must approve the price'] },
      caller: 'Of course. Please ask him, and we will call again. Goodbye. <END>',
    },
  ],
  bello: [
    {
      landlord: 'It is a good time, but I have no free room now. One will be free from February.',
      facts: { vacant: false, moveInDate: '2027-02-01' },
      caller: 'Thank you for telling me. How much will it be?',
    },
    {
      landlord: 'Two hundred and thirty thousand.',
      facts: { askingPriceNgn: 230_000 },
      caller: 'I will tell the student. Goodbye, Hajiya. <END>',
    },
  ],
};
