import {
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
import { RelayCalls, type RelayCall } from './relay-calls';
import { TwilioSignature } from './twilio-signature';

/** What ConversationRelay sends. Other types, such as dtmf, are ignored. */
const messageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('setup'),
    callSid: z.string(),
    customParameters: z.record(z.string(), z.string()),
  }),
  z.object({ type: z.literal('prompt'), voicePrompt: z.string(), last: z.boolean().default(true) }),
  z.object({ type: z.literal('interrupt'), utteranceUntilInterrupt: z.string().default('') }),
  z.object({ type: z.literal('error'), description: z.string().default('') }),
]);
const HANDLED = new Set<unknown>(['setup', 'prompt', 'interrupt', 'error']);

/** Shelta's side of every call, and the simulated landlords' side. */
const PATHS = ['/relay', '/landlord-sim/relay'] as const;
type Path = (typeof PATHS)[number];

/** Speaks ConversationRelay's protocol, on one socket per phone call. */
@Injectable()
export class RelayServer implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RelayServer.name);
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1_024 });
  /** Calls being saved, so a shutdown waits for them. */
  private readonly saving = new Set<Promise<void>>();

  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly signature: TwilioSignature,
    private readonly calls: RelayCalls,
    private readonly config: Config,
  ) {}

  onApplicationBootstrap() {
    const server = this.adapter.httpAdapter.getHttpServer() as Server;
    server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const signature = request.headers['x-twilio-signature'];
      const path = PATHS.find((known) => known === request.url);
      if (
        !path ||
        !this.signature.isSocketValid(Array.isArray(signature) ? signature[0] : signature, path)
      ) {
        this.logger.warn('Refused a relay connection that Twilio did not sign');
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      this.sockets.handleUpgrade(request, socket, head, (client) => this.accept(client, path));
    });
  }

  async beforeApplicationShutdown() {
    for (const client of this.sockets.clients) client.close(1001);
    await new Promise((resolve) => setTimeout(resolve, 100));
    for (const client of this.sockets.clients) client.terminate();
    await Promise.allSettled(this.saving);
  }

  private accept(client: WebSocket, path: Path) {
    let call: RelayCall | undefined;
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
          const say = (token: string, last: boolean) => send({ type: 'text', token, last });
          call =
            path === '/relay'
              ? await this.calls.shelta(customParameters.legId, callSid, say)
              : this.calls.simulatedLandlord(customParameters.persona, say);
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
          if (received.type === 'interrupt') {
            call.interrupt(received.utteranceUntilInterrupt);
            return;
          }
          heard = `${heard} ${received.voicePrompt}`.trim();
          if (!received.last || !heard) return;
          const said = heard;
          heard = '';
          const goodbye = await call.hear(said);
          if (goodbye === null) return;
          // Ending at once might cut the goodbye off.
          const words = goodbye.split(/\s+/).length;
          const perWord = this.config.get('SPEECH_MS_PER_WORD', { infer: true });
          setTimeout(() => send({ type: 'end' }), (words + 4) * perWord);
        })
        .catch(fail);
    });

    client.on('error', (error) => this.logger.warn(`Relay socket: ${error.message}`));
    const limit = setTimeout(
      () => send({ type: 'end' }),
      this.config.get('MAX_CALL_MS', { infer: true }),
    );
    client.on('close', () => {
      clearTimeout(limit);
      const save = ready
        .catch(() => undefined)
        .then(() => call?.closed())
        .catch((error) => this.logger.error(`Could not save a call: ${String(error)}`))
        .finally(() => this.saving.delete(save));
      this.saving.add(save);
    });
  }
}
