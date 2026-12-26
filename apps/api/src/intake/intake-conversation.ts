import { splitEndMarker } from './end-marker';
import {
  applyStudentFacts,
  emptyRequest,
  isComplete,
  readBack,
  type CompleteRequest,
  type StudentFacts,
  type StudentRequest,
} from './request';

export const INTAKE_OPENING =
  'Hi, this is Shelta’s AI assistant. Tell me what room you need, and I will phone landlords for you and call you back. Which area do you want to live in?';
const SAY_AGAIN = 'Sorry, I missed that. Could you say that again?';
const GIVE_UP = 'Sorry, something is wrong on my side. Please call again in a few minutes. Goodbye.';
/** A call that gets nowhere is ended rather than paid for. */
const MAX_STUDENT_TURNS = 25;

export interface IntakeTurn {
  speaker: 'agent' | 'student';
  text: string;
  at: Date;
  interrupted: boolean;
}

export interface IntakeModel {
  reply(
    turns: readonly IntakeTurn[],
    request: StudentRequest,
    signal: AbortSignal,
  ): AsyncIterable<string>;
  extract(
    exchange: { agent: string; student: string },
    request: StudentRequest,
  ): Promise<StudentFacts>;
}

/** confirmed: calls are starting. abandoned: the student left. failed: our fault. */
export type IntakeOutcome = 'confirmed' | 'abandoned' | 'failed';

/**
 * One student's intake call, from the opening to the goodbye. It knows nothing
 * of Twilio: it is told what the student said, and says things back.
 */
export class IntakeConversation {
  readonly turns: IntakeTurn[] = [];
  readonly latenciesMs: number[] = [];
  request = emptyRequest();

  private agreed = false;
  private readBackDone = false;
  private finished = false;
  private failures = 0;
  private studentTurns = 0;
  /** Facts are applied in the order the student spoke, even across interruptions. */
  private reading: Promise<void> = Promise.resolve();
  private speaking = new AbortController();

  constructor(
    private readonly options: {
      model: IntakeModel;
      /** YYYY-MM-DD */
      today: string;
      /** Speaks a piece of the reply. `last` ends it. */
      say: (text: string, last: boolean) => void;
      /** Starts the landlord calls. Returns the goodbye. */
      confirm: (request: CompleteRequest) => Promise<string>;
      onError?: (error: unknown) => void;
    },
  ) {
    this.addTurn('agent', INTAKE_OPENING);
  }

  /** The student cut in after hearing this much. */
  interrupt(heard: string): void {
    this.speaking.abort();
    const last = this.turns.at(-1);
    if (last?.speaker !== 'agent') return;
    last.text = heard.trim();
    last.interrupted = true;
  }

  /** The line is gone, so nothing more is said or started. */
  hangUp(): void {
    this.finished = true;
    this.speaking.abort();
  }

  /** Answers one student turn. Returns how the call ended, or null if it goes on. */
  async hear(student: string): Promise<IntakeOutcome | null> {
    if (this.finished) return null;
    const startedAt = performance.now();
    this.speaking.abort();
    const { signal } = (this.speaking = new AbortController());

    const agent = this.turns.at(-1)?.text ?? '';
    this.addTurn('student', student);
    this.studentTurns++;

    // The reply starts now but is held until this turn's facts are in, because
    // they decide whether the request is read back instead.
    const reply = splitEndMarker(this.options.model.reply(this.turns, this.request, signal));
    const firstPiece = reply.next();
    firstPiece.catch(() => undefined);

    this.reading = this.read({ agent, student }, this.reading);
    await this.reading;
    if (signal.aborted) return null;

    if (isComplete(this.request)) {
      if (this.readBackDone && this.agreed) {
        this.speaking.abort();
        return this.finishBy(this.request, startedAt);
      }
      if (!this.readBackDone) {
        this.speaking.abort();
        this.speaking = new AbortController();
        this.readBackDone = true;
        this.agreed = false;
        this.speak(readBack(this.request), startedAt);
        return null;
      }
    }
    if (this.studentTurns >= MAX_STUDENT_TURNS) {
      this.speaking.abort();
      return this.end('failed', GIVE_UP, startedAt);
    }
    return this.speakReply(reply, firstPiece, signal, startedAt);
  }

  private async read(
    exchange: { agent: string; student: string },
    before: Promise<void>,
  ): Promise<void> {
    const extraction = this.options.model.extract(exchange, this.request).catch((error) => {
      this.options.onError?.(error);
      return {} as StudentFacts;
    });
    const [facts] = await Promise.all([extraction, before]);
    const updated = applyStudentFacts(this.request, facts, exchange, this.options.today);
    const changed = Object.entries(updated).some(
      ([key, value]) => value !== this.request[key as keyof StudentRequest],
    );
    this.request = updated;
    if (changed) this.readBackDone = false;
    if (facts.agreed != null) this.agreed = facts.agreed;
  }

  private async speakReply(
    reply: AsyncGenerator<string, boolean>,
    firstPiece: Promise<IteratorResult<string, boolean>>,
    signal: AbortSignal,
    startedAt: number,
  ): Promise<IntakeOutcome | null> {
    let turn: IntakeTurn | undefined;
    try {
      let step = await firstPiece;
      while (!step.done) {
        if (signal.aborted) return null;
        if (!turn) {
          turn = this.addTurn('agent', '');
          this.latenciesMs.push(Math.round(performance.now() - startedAt));
        }
        turn.text += step.value;
        this.options.say(step.value, false);
        step = await reply.next();
      }
      if (signal.aborted) return null;
      if (!turn && !step.value) throw new Error('The model gave an empty reply');
      this.options.say('', true);
      this.failures = 0;
      if (!step.value) return null;
      this.finished = true;
      return 'abandoned';
    } catch (error) {
      if (signal.aborted) return null;
      this.options.onError?.(error);
      if (++this.failures > 1) return this.end('failed', GIVE_UP, startedAt);
      this.speak(SAY_AGAIN, startedAt);
      return null;
    }
  }

  private async finishBy(request: CompleteRequest, startedAt: number): Promise<IntakeOutcome> {
    // Set before waiting, so nothing said meanwhile can start a second round.
    this.finished = true;
    try {
      return this.end('confirmed', await this.options.confirm(request), startedAt);
    } catch (error) {
      this.options.onError?.(error);
      return this.end('failed', GIVE_UP, startedAt);
    }
  }

  private end(outcome: IntakeOutcome, goodbye: string, startedAt: number): IntakeOutcome {
    this.finished = true;
    this.speak(goodbye, startedAt);
    return outcome;
  }

  private speak(text: string, startedAt: number): void {
    this.addTurn('agent', text);
    this.latenciesMs.push(Math.round(performance.now() - startedAt));
    this.options.say(text, true);
  }

  private addTurn(speaker: IntakeTurn['speaker'], text: string): IntakeTurn {
    const turn = { speaker, text, at: new Date(), interrupted: false };
    this.turns.push(turn);
    return turn;
  }
}
