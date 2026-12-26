import type { ChatRequest, LlmClient } from '../llm/llm';
import { emptyOffer } from './offer';
import { llmExtractor, llmSpeaker } from './speakers';
import type { Turn } from './text-call';

class RecordingLlm implements LlmClient {
  requests: ChatRequest[] = [];
  constructor(private readonly reply: unknown = 'ok') {}
  async *stream(request: ChatRequest) {
    this.requests.push(request);
    yield String(this.reply);
  }
  json(request: ChatRequest) {
    this.requests.push(request);
    return Promise.resolve(this.reply);
  }
}

const drain = async (stream: AsyncIterable<string>) => {
  let text = '';
  for await (const piece of stream) text += piece;
  return text;
};

describe('llmSpeaker', () => {
  const turns: Turn[] = Array.from({ length: 11 }, (_, i) => ({
    speaker: i % 2 ? 'landlord' : 'caller',
    text: `t${i}`,
  }));

  it('sends the prompt and the last 8 turns, its own as the assistant', async () => {
    const llm = new RecordingLlm();
    const speaker = llmSpeaker(llm, { self: 'landlord', system: () => 'PROMPT' });
    await drain(speaker(turns, emptyOffer()));

    const { messages } = llm.requests[0];
    expect(messages[0]).toEqual({ role: 'system', content: 'PROMPT' });
    expect(messages.slice(1)).toHaveLength(8);
    expect(messages[1]).toEqual({ role: 'assistant', content: 't3' });
    expect(messages.at(-1)).toEqual({ role: 'user', content: 't10' });
  });

  it('gives the prompt the offer so far, so facts outlast the 8 turns', async () => {
    const llm = new RecordingLlm();
    const speaker = llmSpeaker(llm, {
      self: 'caller',
      system: (o, t) => `asking ${o.askingPriceNgn} after ${t.length}`,
    });
    await drain(speaker(turns, { ...emptyOffer(), askingPriceNgn: 280_000 }));
    expect(llm.requests[0].messages[0].content).toBe('asking 280000 after 11');
  });
});

it('leaves out a turn cut off before a word was heard, and can be stopped', async () => {
  const llm = new RecordingLlm();
  const { signal } = new AbortController();
  const turns: Turn[] = [
    { speaker: 'caller', text: '' },
    { speaker: 'landlord', text: 'Hello?' },
  ];
  await drain(llmSpeaker(llm, { self: 'caller', system: () => 'P' })(turns, emptyOffer(), signal));
  expect(llm.requests[0].messages.map((m) => m.content)).toEqual(['P', 'Hello?']);
  expect(llm.requests[0].signal).toBe(signal);
});

describe('llmExtractor', () => {
  it('returns checked facts', async () => {
    const extract = llmExtractor(new RecordingLlm({ vacant: true }), '2027-01-11');
    await expect(extract({ caller: 'Is it free?', landlord: 'Yes' }, emptyOffer())).resolves.toMatchObject({
      vacant: true,
    });
  });

  it.each(['2027-01-11', '2026-12-01'])('ignores a move-in date of %s, which is just “now”', async (date) => {
    const extract = llmExtractor(new RecordingLlm({ vacant: true, moveInDate: date }), '2027-01-11');
    const facts = await extract({ caller: '', landlord: 'It is free' }, emptyOffer());
    expect(facts.moveInDate).toBeNull();
  });

  it('refuses facts of the wrong type', async () => {
    const extract = llmExtractor(new RecordingLlm({ askingPriceNgn: '280k' }), '2027-01-11');
    await expect(extract({ caller: '', landlord: '280k' }, emptyOffer())).rejects.toThrow();
  });

  it('shows the model the conditions already known, so it does not repeat them', async () => {
    const llm = new RecordingLlm({});
    const known = { ...emptyOffer(), conditions: ['full year paid upfront'] };
    await llmExtractor(llm, '2027-01-11')({ caller: '', landlord: 'Pay it all at once.' }, known);
    expect(llm.requests[0].messages[1].content).toContain('full year paid upfront');
  });
});
