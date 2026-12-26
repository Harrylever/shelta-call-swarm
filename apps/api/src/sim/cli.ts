import 'dotenv/config';
import { parseArgs } from 'node:util';
import { describeOffer } from '../call/negotiator';
import type { TextCallResult } from '../call/text-call';
import { FireworksClient } from '../llm/fireworks';
import { findPersona, personas, type Persona } from '../personas/personas';
import { liveCall } from './live';
import { offlineCall } from './offline';

const { values } = parseArgs({
  // pnpm passes a leading "--" through.
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    offline: { type: 'boolean', default: false },
    persona: { type: 'string' },
    budget: { type: 'string', default: '250000' },
    'move-in-by': { type: 'string', default: '2027-01-31' },
    // Fixed, because the personas' rooms come free in February and March 2027.
    today: { type: 'string', default: '2027-01-11' },
  },
});

function chooseCall(): (persona: Persona) => Promise<TextCallResult> {
  if (values.offline) return offlineCall;

  const { FIREWORKS_API_KEY: apiKey, FIREWORKS_LIVE_MODEL: model } = process.env;
  if (!apiKey || !model) {
    throw new Error(
      'Set FIREWORKS_API_KEY and FIREWORKS_LIVE_MODEL in apps/api/.env, or run with --offline.',
    );
  }
  const budgetMaxNgn = Number(values.budget);
  if (!Number.isInteger(budgetMaxNgn) || budgetMaxNgn <= 0) {
    throw new Error('--budget must be a whole number of naira, such as 250000.');
  }
  const llm = new FireworksClient({ apiKey, model });
  const student = { budgetMaxNgn, moveInBy: values['move-in-by'], today: values.today };
  return (persona) => liveCall(llm, persona, student);
}

function median(numbers: number[]): number | undefined {
  return numbers.sort((a, b) => a - b)[Math.floor(numbers.length / 2)];
}

function report(persona: Persona, result: TextCallResult): boolean {
  console.log(`\n=== ${persona.name}: ${persona.roomType}, ${persona.area} ===`);
  for (const turn of result.turns) {
    console.log(`${turn.speaker === 'caller' ? 'Shelta' : persona.name}: ${turn.text}`);
  }
  console.log(`\nOffer: ${describeOffer(result.offer)}`);
  if (!values.offline) {
    const times = result.turns
      .filter((turn) => turn.speaker === 'caller')
      .flatMap((turn) => turn.firstTokenMs ?? []);
    console.log(`Median time to first token: ${median(times) ?? '-'} ms`);
  }
  const problems = persona.check(result.offer);
  if (result.endedBy === 'turn_limit') problems.push('the call never ended');
  problems.push(...result.extractionErrors.map((error) => `extraction failed: ${error}`));
  console.log(problems.length ? `MISSED: ${problems.join('; ')}` : 'OK');
  return problems.length === 0;
}

async function main() {
  const call = chooseCall();
  const chosen = values.persona ? [findPersona(values.persona)] : personas;
  const results = await Promise.allSettled(chosen.map((persona) => call(persona)));

  const passed = results.filter((result, i) => {
    if (result.status === 'fulfilled') return report(chosen[i], result.value);
    console.log(`\n=== ${chosen[i].name} ===\nFAILED: ${String(result.reason)}`);
    return false;
  }).length;
  console.log(`\n${passed} of ${chosen.length} calls found what they should.`);
  if (passed < chosen.length) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
