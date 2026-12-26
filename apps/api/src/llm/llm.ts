export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  temperature?: number;
  seed?: number;
  signal?: AbortSignal;
}

export interface LlmClient {
  /** The reply, piece by piece as the model writes it. */
  stream(request: ChatRequest): AsyncIterable<string>;
  /** The reply parsed as JSON. Its shape is not checked. */
  json(request: ChatRequest): Promise<unknown>;
}

/** What Nest provides the LlmClient under. */
export const LLM = Symbol('LlmClient');
/** The model that ranks offers. It may think first, since nobody is waiting on the line. */
export const RANK_LLM = Symbol('RankLlmClient');
