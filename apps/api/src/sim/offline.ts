import { buildOpening } from '../call/negotiator';
import { runTextCall, type Speaker, type TextCallResult } from '../call/text-call';
import type { Persona } from '../personas/personas';
import { recordings } from './recordings';

/** Replays the hand-written call for a persona. Needs no model or network. */
export function offlineCall(persona: Persona): Promise<TextCallResult> {
  const exchanges = recordings[persona.key];
  if (!exchanges) throw new Error(`No recorded call for "${persona.key}"`);
  const facts = exchanges.map((exchange) => exchange.facts);

  return runTextCall({
    opening: buildOpening(persona),
    landlord: replay(exchanges.map((exchange) => exchange.landlord)),
    caller: replay(exchanges.map((exchange) => exchange.caller)),
    extract: () => Promise.resolve(facts.shift() ?? {}),
    maxTurns: exchanges.length * 2 + 1,
  });
}

function replay(lines: string[]): Speaker {
  const queue = [...lines];
  return async function* () {
    yield queue.shift() ?? '';
  };
}
