import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Config, validateEnv } from './config';
import { HealthController } from './health/health.controller';
import { FireworksClient } from './llm/fireworks';
import { LLM } from './llm/llm';
import { PrismaService } from './prisma/prisma.service';
import { DialProcessor } from './swarm/dial.processor';
import { Dialer, TextDialer } from './swarm/dialer';
import { DIAL_QUEUE, SwarmService } from './swarm/swarm.service';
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
    BullModule.registerQueue({ name: DIAL_QUEUE }),
  ],
  controllers: [HealthController, TwilioController],
  providers: [
    PrismaService,
    SwarmService,
    DialProcessor,
    { provide: Dialer, useClass: TextDialer },
    TwilioSignature,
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
  ],
})
export class AppModule {}
