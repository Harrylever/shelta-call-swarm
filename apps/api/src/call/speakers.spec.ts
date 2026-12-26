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
    const speaker = llmSpeaker(llm, { self: 'caller', system: (o) => `asking ${o.askingPriceNgn}` });
    await drain(speaker(turns, { ...emptyOffer(), askingPriceNgn: 280_000 }));
    expect(llm.requests[0].messages[0].content).toBe('asking 280000');
  });
});

describe('llmExtractor', () => {
  it('returns checked facts', async () => {
    const extract = llmExtractor(new RecordingLlm({ vacant: true }), '2027-01-11');
    await expect(extract({ caller: 'Is it free?', landlord: 'Yes' })).resolves.toMatchObject({
      vacant: true,
    });
  });

  it('refuses facts of the wrong type', async () => {
    const extract = llmExtractor(new RecordingLlm({ askingPriceNgn: '280k' }), '2027-01-11');
    await expect(extract({ caller: '', landlord: '280k' })).rejects.toThrow();
  });
});
