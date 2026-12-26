import type { ChatRequest, LlmClient } from './llm';

const BASE_URL = 'https://api.fireworks.ai/inference/v1';
const TIMEOUT_MS = 30_000;
const THINKING_TIMEOUT_MS = 60_000;

interface StreamEvent {
  choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>;
}
interface Completion {
  choices?: Array<{ message?: { content?: string | null } }>;
}

export class FireworksClient implements LlmClient {
  constructor(
    private readonly options: {
      apiKey: string;
      model: string;
      baseUrl?: string;
      /** Lets the model think first. Too slow for a live turn. */
      thinking?: boolean;
    },
  ) {}

  async *stream(request: ChatRequest): AsyncGenerator<string> {
    const response = await this.post(request, { stream: true });
    if (!response.body) throw new Error('Fireworks sent no reply');

    const decoder = new TextDecoder();
    let buffered = '';
    let finished = false;
    for await (const bytes of response.body) {
      buffered += decoder.decode(bytes, { stream: true });
      const lines = buffered.split('\n');
      buffered = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice('data:'.length).trim();
        if (data === '[DONE]') return;
        const choice = (JSON.parse(data) as StreamEvent).choices?.[0];
        if (choice?.delta?.content) yield choice.delta.content;
        if (choice?.finish_reason) finished = true;
      }
    }
    if (!finished) throw new Error('The Fireworks reply was cut off');
  }

  async json(request: ChatRequest): Promise<unknown> {
    const response = await this.post(request, { response_format: { type: 'json_object' } });
    const content = ((await response.json()) as Completion).choices?.[0]?.message?.content;
    if (!content) throw new Error('Fireworks sent no reply');
    return JSON.parse(content);
  }

  private async post(request: ChatRequest, extra: object): Promise<Response> {
    const timeout = AbortSignal.timeout(
      this.options.thinking ? THINKING_TIMEOUT_MS : TIMEOUT_MS,
    );
    const response = await fetch(`${this.options.baseUrl ?? BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.options.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: this.options.model,
        messages: request.messages,
        temperature: request.temperature,
        seed: request.seed,
        // Thinking first would add a second or more to every live turn.
        ...(this.options.thinking
          ? { max_tokens: 8_192 }
          : { max_tokens: 1_024, reasoning_effort: 'none' }),
        ...extra,
      }),
      signal: request.signal ? AbortSignal.any([request.signal, timeout]) : timeout,
    });
    if (!response.ok) {
      await response.body?.cancel();
      // The body can repeat the call, so it stays out of the message.
      throw new Error(`Fireworks answered with status ${response.status}`);
    }
    return response;
  }
}
