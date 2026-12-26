import { END_MARKER } from '../call/text-call';
import type { LlmClient } from '../llm/llm';
import {
  callbackFactsSchema,
  describeOption,
  type CallbackModel,
  type Choice,
  type RoomOption,
} from './callback-conversation';

const HISTORY_TURNS = 8;

const REPLY_RULES = `You are Shelta's AI assistant. You phoned landlords in Minna, Nigeria for a student, and you are now calling the student back with the rooms you found.

Rules:
- Speak as on the phone: one or two short sentences, one question at a time. No lists, no symbols.
- Help the student choose a room, then a time to inspect it. Ask for the first thing under "Still to ask".
- Use only the facts under "Rooms". If something is not there, say you do not know and that they can ask at the inspection.
- Never change a price, and never offer to negotiate again.
- Never say an inspection is booked or that you have asked the landlord already.
- If they ask, say you are an AI.
- If the student wants none of the rooms, say goodbye and write ${END_MARKER} at the very end.`;

const EXTRACT_RULES = `Read one exchange from a call in which AGENT offers a student some rooms to inspect. Return JSON with only what the STUDENT states in this turn. Leave out anything they do not state.

{
  "option": integer, the number of the room they choose to inspect. Not one they only ask about,
  "time": string, when they want to inspect it, in a few words, e.g. "Saturday morning". If they take a time AGENT offered, that time,
  "agreed": boolean, only if AGENT asked whether to go ahead and ask the landlord: true if they say yes, false if they say no
}`;

export function llmCallbackModel(llm: LlmClient, rooms: RoomOption[]): CallbackModel {
  const facts = `Rooms:\n${rooms.map((room, i) => `Option ${i + 1}: ${describeOption(room)}`).join('\n')}`;
  return {
    reply: (turns, choice, signal) =>
      llm.stream({
        messages: [
          {
            role: 'system',
            content: `${REPLY_RULES}\n\n${facts}\n\nBefore the student's last words:\n${describeChoice(choice)}`,
          },
          ...turns.slice(-HISTORY_TURNS).map((turn) => ({
            role: turn.speaker === 'agent' ? ('assistant' as const) : ('user' as const),
            content: turn.text,
          })),
        ],
        temperature: 0.3,
        signal,
      }),
    extract: async ({ agent, student }) =>
      callbackFactsSchema.parse(
        await llm.json({
          messages: [
            { role: 'system', content: `${EXTRACT_RULES}\n\n${facts}` },
            { role: 'user', content: `AGENT: ${agent}\nSTUDENT: ${student}` },
          ],
          temperature: 0,
        }),
      ),
  };
}

function describeChoice({ option, time }: Choice): string {
  const missing = [
    !option && 'which room they want to inspect',
    !time && 'when they want to inspect it',
  ].filter(Boolean);
  return `Chosen: ${option ? `option ${option}` : 'no room'}, ${time ?? 'no time'}.\nStill to ask: ${missing.join('; ') || 'nothing'}.`;
}
