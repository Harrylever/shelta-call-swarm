import { splitEndMarker } from './end-marker';

const SAY_AGAIN = 'Sorry, I missed that. Could you say that again?';
const GIVE_UP = 'Sorry, something is wrong on my side. Please call again in a few minutes. Goodbye.';
/** A call that gets nowhere is ended rather than paid for. */
const MAX_STUDENT_TURNS = 25;

export interface StudentTurn {
  speaker: 'agent' | 'student';
  text: string;
  at: Date;
  interrupted: boolean;
}

export interface Heard {
  agent: string;
  student: string;
}

export interface StudentModel<State, Facts> {
  reply(turns: readonly StudentTurn[], state: State, signal: AbortSignal): AsyncIterable<string>;
  extract(heard: Heard, state: State): Promise<Facts>;
}

/** What one kind of call is about: the facts it needs, and how they are read back. */
export interface CallScript<State extends object, Complete extends State, Facts> {
  opening: string;
  initial: State;
  apply(state: State, facts: Facts, heard: Heard): State;
  isComplete(state: State): state is Complete;
  /** Fixed words, not the model's: this is what the student agrees to. */
  readBack(state: Complete): string;
}

export interface ConversationOptions<Model, Complete> {
  model: Model;
  /** Speaks a piece of the reply. `last` ends it. */
  say: (text: string, last: boolean) => void;
  /** Does what the student agreed to. Returns the goodbye. */
  confirm: (agreedTo: Complete) => Promise<string>;
  onError?: (error: unknown) => void;
}

/** confirmed: the student said yes, and it is done. abandoned: the student left. failed: our fault. */
export type CallOutcome = 'confirmed' | 'abandoned' | 'failed';

/**
 * One phone call with a student, from the opening to the goodbye. It collects
 * what the script needs, reads it back, and acts only on a yes. It knows
 * nothing of Twilio: it is told what the student said, and says things back.
 */
export class StudentConversation<
  State extends object,
  Complete extends State,
  Facts extends { agreed?: boolean | null },
> {
  readonly turns: StudentTurn[] = [];
  readonly latenciesMs: number[] = [];
  state: State;

  private agreed = false;
  private readBackDone = false;
  private finished = false;
  private failures = 0;
  private studentTurns = 0;
  /** Facts are applied in the order the student spoke, even across interruptions. */
  private reading: Promise<void> = Promise.resolve();
  private speaking = new AbortController();

  constructor(
    private readonly script: CallScript<State, Complete, Facts>,
    private readonly options: ConversationOptions<StudentModel<State, Facts>, Complete>,
  ) {
    this.state = script.initial;
    this.addTurn('agent', script.opening);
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
  async hear(student: string): Promise<CallOutcome | null> {
    if (this.finished) return null;
    const startedAt = performance.now();
    this.speaking.abort();
    const { signal } = (this.speaking = new AbortController());

    const agent = this.turns.at(-1)?.text ?? '';
    this.addTurn('student', student);
    this.studentTurns++;

    // The reply starts now but is held until this turn's facts are in, because
    // they decide whether the request is read back instead.
    const reply = splitEndMarker(this.options.model.reply(this.turns, this.state, signal));
    const firstPiece = reply.next();
    firstPiece.catch(() => undefined);

    this.reading = this.read({ agent, student }, this.reading);
    await this.reading;
    if (signal.aborted) return null;

    if (this.script.isComplete(this.state)) {
      if (this.readBackDone && this.agreed) {
        this.speaking.abort();
        return this.finishBy(this.state, startedAt);
      }
      if (!this.readBackDone) {
        this.speaking.abort();
        this.speaking = new AbortController();
        this.readBackDone = true;
        this.agreed = false;
        this.speak(this.script.readBack(this.state), startedAt);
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
    heard: Heard,
    before: Promise<void>,
  ): Promise<void> {
    const extraction = this.options.model.extract(heard, this.state).catch((error) => {
      this.options.onError?.(error);
      return {} as Facts;
    });
    const [facts] = await Promise.all([extraction, before]);
    const updated = this.script.apply(this.state, facts, heard);
    const changed = Object.entries(updated).some(
      ([key, value]) => value !== this.state[key as keyof State],
    );
    this.state = updated;
    if (changed) this.readBackDone = false;
    if (facts.agreed != null) this.agreed = facts.agreed;
  }

  private async speakReply(
    reply: AsyncGenerator<string, boolean>,
    firstPiece: Promise<IteratorResult<string, boolean>>,
    signal: AbortSignal,
    startedAt: number,
  ): Promise<CallOutcome | null> {
    let turn: StudentTurn | undefined;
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

  private async finishBy(state: Complete, startedAt: number): Promise<CallOutcome> {
    // Set before waiting, so nothing said meanwhile can start a second round.
    this.finished = true;
    try {
      return this.end('confirmed', await this.options.confirm(state), startedAt);
    } catch (error) {
      this.options.onError?.(error);
      return this.end('failed', GIVE_UP, startedAt);
    }
  }

  private end(outcome: CallOutcome, goodbye: string, startedAt: number): CallOutcome {
    this.finished = true;
    this.speak(goodbye, startedAt);
    return outcome;
  }

  private speak(text: string, startedAt: number): void {
    this.addTurn('agent', text);
    this.latenciesMs.push(Math.round(performance.now() - startedAt));
    this.options.say(text, true);
  }

  private addTurn(speaker: StudentTurn['speaker'], text: string): StudentTurn {
    const turn = { speaker, text, at: new Date(), interrupted: false };
    this.turns.push(turn);
    return turn;
  }
}
