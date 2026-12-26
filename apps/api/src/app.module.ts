import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import twilio from 'twilio';
import { BoardFeed } from './board/board-feed';
import { BoardController } from './board/board.controller';
import { BoardService } from './board/board.service';
import { CallbackService } from './callback/callback.service';
import { SearchProcessor } from './callback/search.processor';
import { Config, validateEnv } from './config';
import { HealthController } from './health/health.controller';
import { FireworksClient } from './llm/fireworks';
import { LLM, RANK_LLM } from './llm/llm';
import { PrismaService } from './prisma/prisma.service';
import { DialProcessor } from './swarm/dial.processor';
import { Dialer, TextDialer } from './swarm/dialer';
import { LandlordCalls } from './swarm/landlord-calls';
import { DIAL_QUEUE, SEARCH_QUEUE } from './swarm/queues';
import { SwarmService } from './swarm/swarm.service';
import { LandlordSimController } from './twilio/landlord-sim.controller';
import { LocalPhone, Phone, TwilioPhone } from './twilio/phone';
import { RelayCalls } from './twilio/relay-calls';
import { RelayServer } from './twilio/relay.server';
import { TwilioSignature } from './twilio/twilio-signature';
import { TwilioController } from './twilio/twilio.controller';

@Global()
@Module({
  imports: [ConfigModule.forRoot({ validate: validateEnv })],
  providers: [{ provide: Config, useExisting: ConfigService }],
  exports: [Config],
})
class SettingsModule {}

@Module({
  imports: [
    SettingsModule,
    BullModule.forRootAsync({
      inject: [Config],
      useFactory: (config: Config) => ({
        connection: { url: config.get('REDIS_URL', { infer: true }) },
      }),
    }),
    BullModule.registerQueue({ name: DIAL_QUEUE }, { name: SEARCH_QUEUE }),
  ],
  controllers: [HealthController, TwilioController, LandlordSimController, BoardController],
  providers: [
    PrismaService,
    BoardFeed,
    BoardService,
    SwarmService,
    DialProcessor,
    CallbackService,
    SearchProcessor,
    TextDialer,
    LandlordCalls,
    Dialer,
    TwilioSignature,
    RelayCalls,
    RelayServer,
    {
      provide: LLM,
      inject: [Config],
      useFactory: (config: Config) =>
        new FireworksClient({
          apiKey: config.get('FIREWORKS_API_KEY', { infer: true }),
          model: config.get('FIREWORKS_LIVE_MODEL', { infer: true }),
        }),
    },
    {
      provide: RANK_LLM,
      inject: [Config],
      useFactory: (config: Config) =>
        new FireworksClient({
          apiKey: config.get('FIREWORKS_API_KEY', { infer: true }),
          model: config.get('FIREWORKS_RANK_MODEL', { infer: true }),
          thinking: true,
        }),
    },
    {
      provide: Phone,
      inject: [Config],
      useFactory: (config: Config) => {
        const accountSid = config.get('TWILIO_ACCOUNT_SID', { infer: true });
        const from = config.get('TWILIO_PHONE_NUMBER', { infer: true });
        if (!accountSid || !from) return new LocalPhone();
        const client = twilio(accountSid, config.get('TWILIO_AUTH_TOKEN', { infer: true }));
        return new TwilioPhone(client.calls, from, config.get('PUBLIC_URL', { infer: true }));
      },
    },
  ],
})
export class AppModule {}
