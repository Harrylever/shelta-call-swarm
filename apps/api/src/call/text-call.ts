import { applyFacts, emptyOffer, type Exchange, type Facts, type Offer } from './offer';

/** A speaker writes this at the end of the reply that ends the call. Never spoken. */
export const END_MARKER = '<END>';

export interface Turn {
  speaker: 'caller' | 'landlord';
  text: string;
  /** How long the first token took. Absent on the opening, which is not generated. */
  firstTokenMs?: number;
}

/** Streams the next reply, given the call and the offer so far. */
export type Speaker = (turns: readonly Turn[], offer: Offer) => AsyncIterable<string>;

/** Reads the facts out of one landlord turn, given what was known before it. */
export type Extractor = (exchange: Exchange, offer: Offer) => Promise<Facts>;

export interface TextCallResult {
  turns: Turn[];
  offer: Offer;
  endedBy: Turn['speaker'] | 'turn_limit';
  extractionErrors: string[];
}

/** Runs caller against landlord in text, with no phone call. */
export async function runTextCall(options: {
  opening: string;
  caller: Speaker;
  landlord: Speaker;
  extract: Extractor;
  maxTurns: number;
}): Promise<TextCallResult> {
  const turns: Turn[] = [{ speaker: 'caller', text: options.opening }];
  const extractionErrors: string[] = [];
  let offer = emptyOffer();
  // Facts are applied in turn order, however long each extraction takes.
  let extraction = Promise.resolve();
  let endedBy: TextCallResult['endedBy'] = 'turn_limit';

  while (turns.length < options.maxTurns) {
    const previous = turns[turns.length - 1];
    const speaker = previous.speaker === 'caller' ? 'landlord' : 'caller';
    const { ended, ...turn } = await listen(speaker, options[speaker](turns, offer));
    if (turn.text) turns.push(turn);

    if (speaker === 'landlord' && turn.text) {
      const exchange = { caller: previous.text, landlord: turn.text };
      const facts = options.extract(exchange, offer);
      // The replies never wait for this, so it runs alongside them.
      extraction = Promise.allSettled([facts, extraction]).then(([result]) => {
        if (result.status === 'fulfilled') offer = applyFacts(offer, result.value, exchange);
        else extractionErrors.push(messageOf(result.reason));
      });
    }
    if (ended) {
      endedBy = speaker;
      break;
    }
  }

  await extraction;
  return { turns, offer, endedBy, extractionErrors };
}

async function listen(
  speaker: Turn['speaker'],
  reply: AsyncIterable<string>,
): Promise<Turn & { ended: boolean }> {
  const startedAt = performance.now();
  let firstTokenMs: number | undefined;
  let raw = '';
  for await (const piece of reply) {
    firstTokenMs ??= Math.round(performance.now() - startedAt);
    raw += piece;
  }
  const ended = raw.includes(END_MARKER);
  const text = raw.replaceAll(END_MARKER, '').trim();
  if (!text && !ended) throw new Error(`The ${speaker} gave an empty reply`);
  return { speaker, text, firstTokenMs, ended };
}

const messageOf = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));
