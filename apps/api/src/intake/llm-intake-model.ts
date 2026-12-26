import { END_MARKER } from '../call/text-call';
import type { LlmClient } from '../llm/llm';
import type { IntakeModel } from './intake-conversation';
import { ROOM_TYPES, studentFactsSchema, type StudentRequest } from './request';

const HISTORY_TURNS = 8;

const REPLY_RULES = `You are Shelta's AI assistant, taking an intake call from a student who needs a room in Minna, Nigeria. After this call, you phone up to eight landlords for them, all at once, and call the student back in about five minutes with what you found.

Rules:
- Speak as on the phone: one or two short sentences, one question at a time. No lists, no symbols.
- Ask only for the first thing under "Still to ask". If nothing is left there, answer what the student said, then ask if you should go ahead and call landlords.
- If the student is unsure, help them: any area or any kind of room is fine.
- Never invent a room, a price or a landlord. You do not know what is free until you have called.
- Never say that you are calling landlords already.
- If they ask, say you are an AI.
- If the student no longer wants a room, say goodbye and write ${END_MARKER} at the very end.`;

const extractRules = (today: string) => `Read one exchange from a student's call about finding a room in Minna, Nigeria. Return JSON with only what the STUDENT states in this turn. Leave out anything they do not state.

{
  "area": string, the area they want to live in, e.g. "Bosso", "Tunga", "Gidan Kwano". "any" if they do not mind, or only say near FUTMinna or anywhere in Minna,
  "roomType": one of ${ROOM_TYPES.map((type) => `"${type}"`).join(', ')}. "any" if they do not mind,
  "budgetMaxNgn": integer, the most they can pay for a year, in naira,
  "moveInBy": "YYYY-MM-DD", the latest date they need to move in,
  "agreed": boolean, only if AGENT asked whether to go ahead and call landlords: true if they say yes, false if they say no
}

Rent is spoken in thousands: "two-fifty" is 250000. A self-contained room is a "self-con". "Now" or "as soon as possible" is today; a month alone means its last day. Today is ${today}.`;

export function describeRequest(request: StudentRequest): string {
  const known = [
    request.area && `area: ${request.area}`,
    request.roomType && `room: ${request.roomType}`,
    request.budgetMaxNgn && `budget: ${request.budgetMaxNgn} naira a year`,
    request.moveInBy && `move in by: ${request.moveInBy}`,
  ].filter(Boolean);
  const missing = [
    !request.area && 'the area they want to live in',
    !request.roomType && 'the kind of room, such as a self-con or a room and parlour',
    !request.budgetMaxNgn && 'the most they can pay for a year',
    !request.moveInBy && 'when they need to move in',
  ].filter(Boolean);
  return `Known: ${known.join('; ') || 'nothing'}.\nStill to ask: ${missing.join('; ') || 'nothing'}.`;
}

export function llmIntakeModel(llm: LlmClient, today: string): IntakeModel {
  return {
    reply: (turns, request, signal) =>
      llm.stream({
        messages: [
          { role: 'system', content: `${REPLY_RULES}\n\nBefore the student's last words:\n${describeRequest(request)}` },
          ...turns.slice(-HISTORY_TURNS).map((turn) => ({
            role: turn.speaker === 'agent' ? ('assistant' as const) : ('user' as const),
            content: turn.text,
          })),
        ],
        temperature: 0.3,
        signal,
      }),
    extract: async ({ agent, student }) =>
      studentFactsSchema.parse(
        await llm.json({
          messages: [
            { role: 'system', content: extractRules(today) },
            { role: 'user', content: `AGENT: ${agent}\nSTUDENT: ${student}` },
          ],
          temperature: 0,
        }),
      ),
  };
}
