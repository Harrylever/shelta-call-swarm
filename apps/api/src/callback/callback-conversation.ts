import { z } from 'zod';
import { namesATime } from '../call/offer';
import {
  StudentConversation,
  type ConversationOptions,
  type StudentModel,
} from '../call/student-conversation';
import { spokenDate } from '../spoken-date';

/** A room as it is read to the student. */
export interface RoomOption {
  offerId: string;
  landlordName: string;
  area: string;
  roomType: string;
  priceNgn: number;
  /** False while it is only the asking price. */
  priceAgreed: boolean;
  /** YYYY-MM-DD, or null when it is free now. */
  freeFrom: string | null;
  conditions: string[];
  inspectionSlots: string[];
  /** Within the budget and free in time. */
  fits: boolean;
}

/** What the student has chosen. Options count from 1, as they are read out. */
export interface Choice {
  option: number | null;
  /** In the student's own words. */
  time: string | null;
}
export type CompleteChoice = { [K in keyof Choice]: NonNullable<Choice[K]> };

export const callbackFactsSchema = z.object({
  option: z.number().int().nullish(),
  time: z.string().trim().max(80).nullish(),
  /** The student said yes to the inspection being asked for. */
  agreed: z.boolean().nullish(),
});
export type CallbackFacts = z.infer<typeof callbackFactsSchema>;
export type CallbackModel = StudentModel<Choice, CallbackFacts>;

/** Read from the landlords' answers in fixed words, so a price is never the model's. */
export function callbackOpening(options: RoomOption[], landlordsSpokenTo: number): string {
  const spokenTo = `Hi, this is Shelta’s AI assistant, calling you back about your room. I spoke to ${landlordsSpokenTo} ${landlordsSpokenTo === 1 ? 'landlord' : 'landlords'}`;
  const one = options.length === 1;
  const found = options.some((option) => option.fits)
    ? `, and ${one ? 'this is' : 'these are'} the best for you.`
    : `. Nothing fits everything you asked for, but ${one ? 'this is' : 'these are'} the closest.`;
  const question = one ? 'Would you like to inspect it?' : 'Which one would you like to inspect?';
  return [
    spokenTo + found,
    ...options.map((option, i) => `Option ${i + 1}: ${describeOption(option)}`),
    question,
  ].join(' ');
}

/** The whole callback when there is no room to offer. */
export function nothingFound(landlordsSpokenTo: number): string {
  const result =
    landlordsSpokenTo === 0
      ? 'I could not get through to any landlord'
      : 'The landlords I spoke to have no room to offer you';
  return `Hi, this is Shelta’s AI assistant, calling you back about your room. I am sorry. ${result} this time. Please call again another day. Goodbye.`;
}

export function describeOption(option: RoomOption): string {
  const price = `${option.priceNgn.toLocaleString('en-NG')} naira a year`;
  const free = option.freeFrom ? `free from ${spokenDate(option.freeFrom)}` : 'free now';
  const terms = option.conditions.slice(0, 3).join(', ');
  const slots = option.inspectionSlots.slice(0, 3).join(', or ');
  return [
    `a ${option.roomType} in ${option.area}, with ${option.landlordName}.`,
    option.priceAgreed
      ? `${price}, ${free}.`
      : `The asking price is ${price}, not agreed yet, ${free}.`,
    terms && `The landlord’s terms: ${terms}.`,
    slots && `Times to see it: ${slots}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** The call back to the student: which room they want to see, and when. */
export class CallbackConversation extends StudentConversation<
  Choice,
  CompleteChoice,
  CallbackFacts
> {
  constructor(
    options: ConversationOptions<CallbackModel, CompleteChoice> & {
      options: RoomOption[];
      landlordsSpokenTo: number;
    },
  ) {
    const rooms = options.options;
    super(
      {
        opening: callbackOpening(rooms, options.landlordsSpokenTo),
        initial: { option: rooms.length === 1 ? 1 : null, time: null },
        apply(choice, facts) {
          const option = facts.option && rooms[facts.option - 1] ? facts.option : choice.option;
          const time = facts.time && namesATime(facts.time) ? facts.time : null;
          // A time was chosen for one landlord, so it does not carry over.
          return { option, time: time ?? (option === choice.option ? choice.time : null) };
        },
        isComplete: (choice): choice is CompleteChoice =>
          choice.option !== null && choice.time !== null,
        readBack({ option, time }) {
          const room = rooms[option - 1];
          return `So, I will ask ${room.landlordName} for an inspection of the ${room.roomType} in ${room.area}, ${time}. Shall I go ahead?`;
        },
      },
      options,
    );
  }
}
