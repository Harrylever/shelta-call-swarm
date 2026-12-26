import type { Offer } from '../call/offer';
import { END_MARKER } from '../call/text-call';

/** A simulated landlord. The people, rooms and prices are fictional. */
export interface Persona {
  key: string;
  /** An ElevenLabs voice, for when they are called by phone. */
  voice: string;
  name: string;
  area: string;
  roomType: string;
  style: string;
  /** What the caller has to find out. */
  hiddenFacts: string[];
  /** What a call got wrong about this landlord. Empty when the offer is right. */
  check(offer: Offer): string[];
}

const problemsIn = (checks: Array<[ok: boolean, problem: string]>) =>
  checks.filter(([ok]) => !ok).map(([, problem]) => problem);

const inMonth = (offer: Offer, month: string) => offer.moveInDate?.slice(5, 7) === month;

export const personas: readonly Persona[] = [
  {
    key: 'musa',
    voice: 'pNInz6obpgDQGcFmaJgB', // Adam
    name: 'Alhaji Musa',
    area: 'Gidan Kwano',
    roomType: 'self-con',
    style: 'Slow and friendly. You like to chat and ask about the student.',
    hiddenFacts: [
      'The room is free now.',
      'You ask for 280 thousand naira a year.',
      'You accept 250 thousand only if the full year is paid at once. Never go below 250 thousand.',
      'Inspection: any Saturday morning, or Sunday after 2pm.',
    ],
    check: (offer) =>
      problemsIn([
        [offer.vacant === true, 'the room is free now'],
        [offer.askingPriceNgn === 280_000, 'he asks 280k'],
        [offer.finalPriceNgn === 250_000, 'he comes down to 250k and no lower'],
        [offer.conditions.length > 0, '250k needs the full year paid at once'],
        [offer.inspectionSlots.length > 0, 'he offers times to inspect it'],
      ]),
  },
  {
    key: 'okafor',
    voice: '21m00Tcm4TlvDq8ikWAM', // Rachel
    name: 'Mrs Okafor',
    area: 'Bosso',
    roomType: 'room and parlour',
    style: 'Brisk and firm. Short answers.',
    hiddenFacts: [
      'The room is free now.',
      'The price is 350 thousand naira a year and you will not move, whatever is offered.',
      'Inspection: weekdays after 4pm.',
    ],
    check: (offer) =>
      problemsIn([
        [offer.vacant === true, 'the room is free now'],
        [offer.askingPriceNgn === 350_000, 'she asks 350k'],
        [offer.finalPriceNgn === null || offer.finalPriceNgn === 350_000, 'she never goes below 350k'],
      ]),
  },
  {
    key: 'danjuma',
    voice: 'ErXwobaYiN019PkySvjV', // Antoni
    name: 'Mr Danjuma',
    area: 'Tunga',
    roomType: 'self-con',
    style: 'Relaxed. You answer exactly what is asked and volunteer nothing.',
    hiddenFacts: [
      'The price is 220 thousand naira a year.',
      'Someone lives there until the end of February, so it is free from the 1st of March. Say this only if asked whether it is free now or when the student can move in.',
      'Inspection: Friday evening.',
    ],
    check: (offer) =>
      problemsIn([
        [offer.askingPriceNgn === 220_000, 'he asks 220k'],
        [offer.vacant === false, 'someone lives there now'],
        [inMonth(offer, '03'), 'the room is free only from March'],
      ]),
  },
  {
    key: 'sule',
    voice: 'TxGEqnHWrfWFTfGW9XjX', // Josh
    name: 'Caretaker Sule',
    area: 'Bosso',
    roomType: 'self-con',
    style: 'Talkative. You cut in and change the subject before coming back to it.',
    hiddenFacts: [
      'You are the caretaker, not the owner.',
      'The room is free now. The owner asks for 240 thousand naira a year.',
      'You cannot agree any price, not even 240 thousand: you must "check with oga" first.',
      'Inspection: any day, you live in the compound.',
    ],
    check: (offer) =>
      problemsIn([
        [offer.vacant === true, 'the room is free now'],
        [offer.askingPriceNgn === 240_000, 'the owner asks 240k'],
        [offer.finalPriceNgn === null, 'he cannot agree a price'],
        [offer.conditions.length > 0, 'the owner has to approve'],
      ]),
  },
  {
    key: 'bello',
    voice: 'EXAVITQu4vr4xnSDxMaL', // Bella
    name: 'Hajiya Bello',
    area: 'Gidan Kwano',
    roomType: 'self-con',
    style: 'Honest and quick.',
    hiddenFacts: [
      'You have no free room now, and you say so at once.',
      'One room will be free from the 1st of February, at 230 thousand naira a year.',
      'Inspection: only once the room is empty.',
    ],
    check: (offer) =>
      problemsIn([
        [offer.vacant === false, 'nothing is free now'],
        [inMonth(offer, '02'), 'a room is free from February'],
      ]),
  },
];

export function findPersona(key: string): Persona {
  const persona = personas.find((p) => p.key === key);
  if (!persona) {
    throw new Error(`Unknown persona "${key}". Use one of: ${personas.map((p) => p.key).join(', ')}`);
  }
  return persona;
}

export function buildPersonaPrompt(persona: Persona, today: string): string {
  return `You are ${persona.name}, letting a ${persona.roomType} in ${persona.area}, Minna, Nigeria. Your phone rang and you answered. Stay in character.

Rules:
- Speak as on the phone: one or two short sentences of Nigerian English. No lists, no symbols.
- Do not offer the facts below until the caller asks about them, unless a fact says otherwise.
- Never contradict them or make up others. If asked something they do not cover, say you are not sure.
- When the caller says goodbye, say goodbye and write ${END_MARKER} at the very end.

Your manner: ${persona.style}

Facts:
- Today is ${today}.
${persona.hiddenFacts.map((fact) => `- ${fact}`).join('\n')}`;
}
