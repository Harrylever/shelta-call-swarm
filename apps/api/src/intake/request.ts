import { z } from 'zod';
import { amountsSettled } from '../call/offer';

export const ROOM_TYPES = ['self-con', 'room and parlour', 'single room', 'flat', 'any'] as const;

/** What a student is looking for. Null means not said yet. */
export interface StudentRequest {
  /** "any" when the student does not mind. */
  area: string | null;
  roomType: (typeof ROOM_TYPES)[number] | null;
  budgetMaxNgn: number | null;
  /** YYYY-MM-DD */
  moveInBy: string | null;
}
export type CompleteRequest = { [K in keyof StudentRequest]: NonNullable<StudentRequest[K]> };

/** What one student turn added, as the model reads it. */
export const studentFactsSchema = z.object({
  area: z.string().trim().max(80).nullish(),
  roomType: z.enum(ROOM_TYPES).nullish(),
  budgetMaxNgn: z.number().int().nonnegative().nullish(),
  moveInBy: z.iso.date().nullish(),
  /** The student said yes to having landlords called. */
  agreed: z.boolean().nullish(),
});
export type StudentFacts = z.infer<typeof studentFactsSchema>;

export const emptyRequest = (): StudentRequest => ({
  area: null,
  roomType: null,
  budgetMaxNgn: null,
  moveInBy: null,
});

export function applyStudentFacts(
  request: StudentRequest,
  facts: StudentFacts,
  exchange: { agent: string; student: string },
  today: string,
): StudentRequest {
  const budget = facts.budgetMaxNgn;
  const budgetWasSaid =
    budget != null && amountsSettled(exchange.agent, exchange.student).has(budget);
  const { moveInBy } = facts;

  return {
    area: facts.area || request.area,
    roomType: facts.roomType ?? request.roomType,
    budgetMaxNgn: budgetWasSaid ? budget : request.budgetMaxNgn,
    moveInBy: moveInBy && moveInBy >= today ? moveInBy : request.moveInBy,
  };
}

export function isComplete(request: StudentRequest): request is CompleteRequest {
  return Object.values(request).every((value) => value !== null);
}

/** Fixed words, not the model's: this is what the student agrees to. */
export function readBack(request: CompleteRequest): string {
  const room = request.roomType === 'any' ? 'any kind of room' : `a ${request.roomType}`;
  const area = request.area.toLowerCase() === 'any' ? 'anywhere in Minna' : `in ${request.area}`;
  const budget = request.budgetMaxNgn.toLocaleString('en-NG');
  const date = new Date(request.moveInBy).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  return `So, ${room} ${area}, for up to ${budget} naira a year, by ${date}. I will phone landlords for you now and call you back on this number. Shall I go ahead?`;
}
