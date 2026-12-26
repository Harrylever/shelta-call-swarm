import { asksNotToBeCalled } from './do-not-call';
import { splitEndMarker } from './end-marker';
import { applyFacts, emptyOffer, type Offer } from './offer';
import type { Extractor, Speaker, Turn } from './text-call';

const SAY_AGAIN = 'Sorry, I missed that. Could you say that again?';
const GIVE_UP = 'Sorry, the line is bad on my side. Thank you for your time. Goodbye.';
const OUT_OF_TIME = 'I have to go now. Thank you for your time. Goodbye.';
const NO_MORE_CALLS = 'I am sorry for disturbing you. I will not call you again. Goodbye.';
/** A call that gets nowhere is ended rather than paid for. */
const MAX_REPLIES = 18;

export interface LiveTurn extends Turn {
  at: Date;
  /** The other side cut in, so `text` stops at what they heard. */
  interrupted: boolean;
}

export interface LiveCallOptions {
  /** Which side of the call this is. */
  self: Turn['speaker'];
  /** Said by Twilio as the call connects. Left out if the other side speaks first. */
  opening?: string;
  reply: Speaker;
  /** Reads the landlord's facts. Only the caller needs them. */
  extract?: Extractor;
  /** Speaks a piece of the reply. `last` ends it. */
  say: (text: string, last: boolean) => void;
  onTurn?: (turn: LiveTurn) => void;
  /** A turn already reported was cut short. */
  onTurnCut?: (turn: LiveTurn) => void;
  onOffer?: (offer: Offer) => void;
  /** The landlord wants no more calls. Only listened for if this is set. */
  onDoNotCall?: () => void;
  onError?: (error: unknown) => void;
}

/** ended: someone said goodbye. failed: our fault. */
export type LiveCallEnd = 'ended' | 'failed';

/**
 * One side of a spoken landlord call. It answers as soon as it is spoken to,
 * reads the facts alongside, and stops when it is cut off. It knows nothing of
 * Twilio: it is told what was said, and says things back.
 */
export class LiveCall {
  readonly turns: LiveTurn[] = [];
  offer: Offer = emptyOffer();

  private finished = false;
  private failures = 0;
  private replies = 0;
  private toldNotToCall = false;
  private speaking = new AbortController();
  /** The reply being spoken, until it is whole and can be reported. */
  private unreported: LiveTurn | undefined;
  /** Facts are applied in the order they were said, however long each takes. */
  private reading: Promise<void> = Promise.resolve();

  constructor(private readonly options: LiveCallOptions) {
    if (options.opening) this.addWholeTurn(options.self, options.opening);
  }

  /** Answers one turn of the other side. Returns how the call ended, or null if it goes on. */
  async hear(text: string): Promise<LiveCallEnd | null> {
    if (this.finished) return null;
    this.stopSpeaking();
    const { signal } = (this.speaking = new AbortController());

    const { self, extract, onDoNotCall } = this.options;
    const asked = this.turns.findLast((turn) => turn.speaker === self)?.text ?? '';
    this.addWholeTurn(self === 'caller' ? 'landlord' : 'caller', text);

    if (onDoNotCall && asksNotToBeCalled(text)) {
      this.doNotCall();
      return this.end('ended', NO_MORE_CALLS);
    }
    if (extract) this.read(extract, { caller: asked, landlord: text });
    if (++this.replies > MAX_REPLIES) return this.end('ended', OUT_OF_TIME);
    return this.speakReply(signal);
  }

  /** The other side cut in after hearing this much. */
  interrupt(heard: string): void {
    this.speaking.abort();
    const last = this.turns.at(-1);
    if (last?.speaker !== this.options.self) return;
    last.text = heard.trim();
    last.interrupted = true;
    if (this.unreported) this.report();
    else this.options.onTurnCut?.(last);
  }

  /** The line is gone, so nothing more is said. */
  hangUp(): void {
    this.finished = true;
    this.stopSpeaking();
  }

  /** Waits for every fact that was said to be read. */
  settled(): Promise<void> {
    return this.reading;
  }

  private read(extract: Extractor, exchange: { caller: string; landlord: string }): void {
    const facts = extract(exchange, this.offer);
    this.reading = Promise.allSettled([facts, this.reading]).then(([result]) => {
      if (result.status === 'rejected') return this.options.onError?.(result.reason);
      if (result.value.doNotCall) this.doNotCall();
      this.offer = applyFacts(this.offer, result.value, exchange);
      this.options.onOffer?.(this.offer);
    });
  }

  private async speakReply(signal: AbortSignal): Promise<LiveCallEnd | null> {
    const startedAt = performance.now();
    let turn: LiveTurn | undefined;
    try {
      const reply = splitEndMarker(this.options.reply(this.turns, this.offer, signal));
      let step = await reply.next();
      while (!step.done) {
        if (signal.aborted) return null;
        if (!turn) {
          turn = this.addTurn(this.options.self, '');
          turn.firstTokenMs = Math.round(performance.now() - startedAt);
          this.unreported = turn;
        }
        turn.text += step.value;
        this.options.say(step.value, false);
        step = await reply.next();
      }
      if (signal.aborted) return null;
      if (!turn && !step.value) throw new Error('The model gave an empty reply');
      this.options.say('', true);
      this.report();
      this.failures = 0;
      if (!step.value) return null;
      this.finished = true;
      return 'ended';
    } catch (error) {
      if (signal.aborted) return null;
      this.options.onError?.(error);
      this.report();
      if (++this.failures > 1) return this.end('failed', GIVE_UP);
      this.speak(SAY_AGAIN);
      return null;
    }
  }

  private doNotCall(): void {
    if (this.toldNotToCall) return;
    this.toldNotToCall = true;
    this.options.onDoNotCall?.();
  }

  private stopSpeaking(): void {
    this.speaking.abort();
    this.report();
  }

  private report(): void {
    const turn = this.unreported;
    this.unreported = undefined;
    if (!turn) return;
    turn.text = turn.text.trim();
    this.options.onTurn?.(turn);
  }

  private end(how: LiveCallEnd, goodbye: string): LiveCallEnd {
    this.finished = true;
    this.speak(goodbye);
    return how;
  }

  private speak(text: string): void {
    this.addWholeTurn(this.options.self, text);
    this.options.say(text, true);
  }

  private addWholeTurn(speaker: Turn['speaker'], text: string): void {
    const turn = this.addTurn(speaker, text);
    this.options.onTurn?.(turn);
  }

  private addTurn(speaker: Turn['speaker'], text: string): LiveTurn {
    const turn: LiveTurn = { speaker, text, at: new Date(), interrupted: false };
    this.turns.push(turn);
    return turn;
  }
}
