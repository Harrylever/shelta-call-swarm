import type { ChatRequest, LlmClient } from '../llm/llm';
import { findPersona } from '../personas/personas';
import { liveCall } from './live';

/** Plays both sides from fixed lines, telling them apart by their prompt. */
class TwoSidedLlm implements LlmClient {
  callerPrompts: string[] = [];
  private readonly landlord = ['280 thousand.', 'Goodbye. <END>'];
  async *stream({ messages }: ChatRequest) {
    if (messages[0].content.startsWith('You are Alhaji Musa')) {
      yield this.landlord.shift() ?? '';
    } else {
      this.callerPrompts.push(messages[0].content);
      yield 'How much is it?';
    }
  }
  json({ messages }: ChatRequest) {
    return Promise.resolve(messages[1].content.includes('280') ? { askingPriceNgn: 280_000 } : {});
  }
}

describe('liveCall', () => {
  it('runs the caller against the persona and tells the caller what it has learnt', async () => {
    const llm = new TwoSidedLlm();
    const result = await liveCall(llm, findPersona('musa'), {
      budgetMaxNgn: 250_000,
      moveInBy: '2027-01-31',
      today: '2027-01-11',
    });
    expect(result.turns.map((t) => t.speaker)).toEqual(['caller', 'landlord', 'caller', 'landlord']);
    expect(result.endedBy).toBe('landlord');
    expect(result.offer.askingPriceNgn).toBe(280_000);
    expect(llm.callerPrompts[0]).toContain('The landlord has said so far:');
  });
});
