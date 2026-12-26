import { buildOpening, type CallBrief } from '../call/negotiator';
import { llmCaller, llmExtractor } from '../call/speakers';
import { runTextCall, type CallListener, type TextCallResult } from '../call/text-call';
import type { LlmClient } from '../llm/llm';
import { llmPersona } from '../personas/llm-persona';
import type { Persona } from '../personas/personas';

const MAX_TURNS = 30;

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

  return runTextCall({
    opening: buildOpening(brief),
    caller: llmCaller(llm, brief),
    landlord: llmPersona(llm, persona, student.today),
    extract: llmExtractor(llm, student.today),
    maxTurns: MAX_TURNS,
    ...listener,
  });
}
