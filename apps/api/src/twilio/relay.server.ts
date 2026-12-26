import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import { Config } from '../config';
import { IntakeConversation, type IntakeOutcome } from '../intake/intake-conversation';
import { llmIntakeModel } from '../intake/llm-intake-model';
import { LLM, type LlmClient } from '../llm/llm';
import { lagosDate } from '../swarm/lagos-date';
import { SwarmService } from '../swarm/swarm.service';
import { TwilioSignature } from './twilio-signature';

/** What ConversationRelay sends. Other types, such as dtmf, are ignored. */
const messageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('setup'),
    callSid: z.string(),
    customParameters: z.object({ legId: z.string() }),
  }),
  z.object({ type: z.literal('prompt'), voicePrompt: z.string(), last: z.boolean().default(true) }),
  z.object({ type: z.literal('interrupt'), utteranceUntilInterrupt: z.string().default('') }),
  z.object({ type: z.literal('error'), description: z.string().default('') }),
]);
const HANDLED = new Set<unknown>(['setup', 'prompt', 'interrupt', 'error']);

/** One ConversationRelay socket per phone call. */
@Injectable()
export class RelayServer implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RelayServer.name);
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1_024 });
  /** Calls being saved, so a shutdown waits for them. */
  private readonly saving = new Set<Promise<void>>();

  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly signature: TwilioSignature,
    private readonly swarm: SwarmService,
    private readonly config: Config,
    @Inject(LLM) private readonly llm: LlmClient,
  ) {}

  onApplicationBootstrap() {
    const server = this.adapter.httpAdapter.getHttpServer() as Server;
    server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const signature = request.headers['x-twilio-signature'];
      if (
        request.url !== '/relay' ||
        !this.signature.isRelayValid(Array.isArray(signature) ? signature[0] : signature)
      ) {
        this.logger.warn('Refused a relay connection that Twilio did not sign');
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      this.sockets.handleUpgrade(request, socket, head, (client) => this.accept(client));
    });
  }

  async beforeApplicationShutdown() {
    for (const client of this.sockets.clients) client.close(1001);
    await new Promise((resolve) => setTimeout(resolve, 100));
    for (const client of this.sockets.clients) client.terminate();
    await Promise.allSettled(this.saving);
  }

  private accept(client: WebSocket) {
    let call: { conversation: IntakeConversation; legId: string } | undefined;
    let outcome: IntakeOutcome | null = null;
    let heard = '';
    // Setup has to finish before anything after it is looked at.
    let ready: Promise<void> = Promise.resolve();

    const send = (message: object) => {
      if (client.readyState === client.OPEN) client.send(JSON.stringify(message));
    };
    const fail = (error: unknown) => {
      this.logger.error(`Relay: ${String(error)}`);
      client.close(1011);
    };

    client.on('message', (data: Buffer) => {
      let message: z.infer<typeof messageSchema>;
      try {
        const raw = JSON.parse(data.toString()) as { type?: unknown };
        if (!HANDLED.has(raw.type)) return;
        message = messageSchema.parse(raw);
      } catch (error) {
        return fail(error);
      }

      if (message.type === 'setup') {
        const { callSid, customParameters } = message;
        ready = ready.then(async () => {
          if (call) throw new Error('A second setup on one socket');
          const { legId } = customParameters;
          const intake = await this.swarm.claimIntake(legId, callSid);
          if (!intake) throw new Error(`No intake waiting for leg ${legId}`);
          call = { conversation: this.converse(intake.searchId, send), legId };
        });
        ready.catch(fail);
        return;
      }
      if (message.type === 'error') {
        this.logger.warn(`ConversationRelay: ${message.description}`);
        return;
      }

      const received = message;
      ready
        .then(async () => {
          if (!call) throw new Error('Speech before setup');
          const { conversation } = call;
          if (received.type === 'interrupt') {
            conversation.interrupt(received.utteranceUntilInterrupt);
            return;
          }
          heard = `${heard} ${received.voicePrompt}`.trim();
          if (!received.last || !heard) return;
          const said = heard;
          heard = '';
          const ended = await conversation.hear(said);
          if (!ended) return;
          outcome = ended;
          // Ending at once might cut the goodbye off.
          const words = (conversation.turns.at(-1)?.text ?? '').split(/\s+/).length;
          const perWord = this.config.get('SPEECH_MS_PER_WORD', { infer: true });
          setTimeout(() => send({ type: 'end' }), (words + 4) * perWord);
        })
        .catch(fail);
    });

    client.on('error', (error) => this.logger.warn(`Relay socket: ${error.message}`));
    client.on('close', () => {
      const save = ready
        .catch(() => undefined)
        .then(async () => {
          if (!call) return;
          const { conversation, legId } = call;
          conversation.hangUp();
          await this.swarm.finishIntake(
            legId,
            outcome,
            conversation.turns,
            conversation.latenciesMs,
          );
        })
        .catch((error) => this.logger.error(`Could not save a call: ${String(error)}`))
        .finally(() => this.saving.delete(save));
      this.saving.add(save);
    });
  }

  private converse(searchId: string, send: (message: object) => void) {
    const today = lagosDate(new Date());
    return new IntakeConversation({
      model: llmIntakeModel(this.llm, today),
      today,
      say: (token, last) => send({ type: 'text', token, last }),
      confirm: (request) => this.swarm.startCalls(searchId, request),
      onError: (error) => this.logger.warn(`Intake for search ${searchId}: ${String(error)}`),
    });
  }
}
