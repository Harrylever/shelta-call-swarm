import { Inject, Injectable, Logger } from '@nestjs/common';
import { CallbackConversation } from '../callback/callback-conversation';
import { CallbackService } from '../callback/callback.service';
import { llmCallbackModel } from '../callback/llm-callback-model';
import { LiveCall, type LiveCallEnd } from '../call/live-call';
import type { CallOutcome } from '../call/student-conversation';
import { IntakeConversation } from '../intake/intake-conversation';
import { llmIntakeModel } from '../intake/llm-intake-model';
import { LLM, type LlmClient } from '../llm/llm';
import { llmPersona } from '../personas/llm-persona';
import { findPersona } from '../personas/personas';
import { lagosDate } from '../swarm/lagos-date';
import { LandlordCalls } from '../swarm/landlord-calls';
import { SwarmService } from '../swarm/swarm.service';

/** What the relay socket needs of a call, whoever is on it. */
export interface RelayCall {
  /** Answers what was said. Returns the goodbye if that ended the call. */
  hear(text: string): Promise<string | null>;
  interrupt(heard: string): void;
  /** The line is gone. Saves what is left to save. */
  closed(): Promise<void>;
}
type Say = (text: string, last: boolean) => void;

/** Finds out which call a socket belongs to, and puts the right agent on it. */
@Injectable()
export class RelayCalls {
  private readonly logger = new Logger(RelayCalls.name);

  constructor(
    private readonly swarm: SwarmService,
    private readonly callbacks: CallbackService,
    private readonly landlords: LandlordCalls,
    @Inject(LLM) private readonly llm: LlmClient,
  ) {}

  /** Shelta's own side of a call. */
  async shelta(legId: string, callSid: string, say: Say): Promise<RelayCall> {
    const claimed = await this.swarm.claimCall(legId, callSid);
    if (!claimed) throw new Error(`No call waiting for leg ${legId}`);
    const { searchId, kind } = claimed;
    if (kind === 'LANDLORD') {
      const { call, close } = await this.landlords.pickedUp(legId, say);
      return relayed(call, close);
    }

    const conversation =
      kind === 'STUDENT_INTAKE'
        ? this.intake(searchId, say)
        : await this.callback(searchId, say);
    return relayed<CallOutcome>(conversation, async (outcome) => {
      conversation.hangUp();
      await this.swarm.saveStudentCall(
        legId,
        outcome,
        conversation.turns,
        conversation.latenciesMs,
      );
      if (kind === 'STUDENT_INTAKE') await this.swarm.intakeEnded(searchId);
      else await this.callbacks.conversationEnded(searchId, outcome);
    });
  }

  /** The simulated landlord's side. Shelta's side does the saving. */
  simulatedLandlord(personaKey: string, say: Say): RelayCall {
    const call = new LiveCall({
      self: 'landlord',
      reply: llmPersona(this.llm, findPersona(personaKey), lagosDate(new Date())),
      say,
      onError: (error) => this.logger.warn(`Simulated ${personaKey}: ${String(error)}`),
    });
    return relayed<LiveCallEnd>(call, () => Promise.resolve(call.hangUp()));
  }

  private intake(searchId: string, say: Say) {
    const today = lagosDate(new Date());
    return new IntakeConversation({
      model: llmIntakeModel(this.llm, today),
      today,
      confirm: (request) => this.swarm.startCalls(searchId, request),
      say,
      onError: this.warnAbout(searchId),
    });
  }

  private async callback(searchId: string, say: Say) {
    const { rooms, landlordsSpokenTo } = await this.callbacks.roomsFor(searchId);
    return new CallbackConversation({
      options: rooms,
      landlordsSpokenTo,
      model: llmCallbackModel(this.llm, rooms),
      confirm: (choice) =>
        this.callbacks.requestInspection(searchId, rooms[choice.option - 1], choice),
      say,
      onError: this.warnAbout(searchId),
    });
  }

  private warnAbout(searchId: string) {
    return (error: unknown) =>
      this.logger.warn(`Student call for search ${searchId}: ${String(error)}`);
  }
}

/** Remembers how the conversation ended, for when the line closes. */
function relayed<End extends string>(
  conversation: {
    turns: ReadonlyArray<{ text: string }>;
    hear(text: string): Promise<End | null>;
    interrupt(heard: string): void;
  },
  close: (end: End | null) => Promise<void>,
): RelayCall {
  let end: End | null = null;
  return {
    async hear(text) {
      const ended = await conversation.hear(text);
      if (!ended) return null;
      end = ended;
      return conversation.turns.at(-1)?.text ?? '';
    },
    interrupt: (heard) => conversation.interrupt(heard),
    closed: () => close(end),
  };
}
