import {
  buildNegotiatorPrompt,
  buildOpening,
  describeProgress,
  type CallBrief,
} from '../call/negotiator';
import { llmExtractor, llmSpeaker } from '../call/speakers';
import { runTextCall, type CallListener, type TextCallResult } from '../call/text-call';
import type { LlmClient } from '../llm/llm';
import { buildPersonaPrompt, type Persona } from '../personas/personas';

const MAX_TURNS = 30;
/** Keeps a persona's answers close to the same from one run to the next. */
const PERSONA_SEED = 7;

/** The caller agent against a persona agent, both on a real model. */
export function liveCall(
  llm: LlmClient,
  persona: Persona,
  student: Pick<CallBrief, 'budgetMaxNgn' | 'moveInBy' | 'today'>,
  listener: CallListener = {},
): Promise<TextCallResult> {
  const brief: CallBrief = {
    ...student,
    landlordName: persona.name,
    area: persona.area,
    roomType: persona.roomType,
  };
  const callerPrompt = buildNegotiatorPrompt(brief);
  const personaPrompt = buildPersonaPrompt(persona, student.today);

  return runTextCall({
    opening: buildOpening(brief),
    caller: llmSpeaker(llm, {
      self: 'caller',
      system: (offer, turns) =>
        `${callerPrompt}\n\n${describeProgress(
          offer,
          turns.filter((turn) => turn.speaker === 'caller').length,
        )}`,
      temperature: 0.3,
    }),
    landlord: llmSpeaker(llm, {
      self: 'landlord',
      system: () => personaPrompt,
      temperature: 0.3,
      seed: PERSONA_SEED,
    }),
    extract: llmExtractor(llm, student.today),
    maxTurns: MAX_TURNS,
    ...listener,
  });
}
