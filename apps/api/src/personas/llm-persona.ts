import { llmSpeaker } from '../call/speakers';
import type { Speaker } from '../call/text-call';
import type { LlmClient } from '../llm/llm';
import { buildPersonaPrompt, type Persona } from './personas';

/** Keeps a persona's answers close to the same from one run to the next. */
const SEED = 7;

/** A simulated landlord's side of a call. */
export function llmPersona(llm: LlmClient, persona: Persona, today: string): Speaker {
  const prompt = buildPersonaPrompt(persona, today);
  return llmSpeaker(llm, {
    self: 'landlord',
    system: () => prompt,
    temperature: 0.3,
    seed: SEED,
  });
}
