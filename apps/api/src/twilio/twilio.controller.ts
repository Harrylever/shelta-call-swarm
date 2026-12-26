import { Body, Controller, ForbiddenException, Header, Headers, HttpCode, Post, Query, Req } from '@nestjs/common';
import { CallbackService } from '../callback/callback.service';
import { INTAKE_OPENING } from '../intake/intake-conversation';
import { LandlordCalls } from '../swarm/landlord-calls';
import { SwarmService } from '../swarm/swarm.service';
import { conversationTwiml, sayAndHangUpTwiml } from './conversation-twiml';
import { TwilioSignature } from './twilio-signature';

@Controller('twilio')
export class TwilioController {
  constructor(
    private readonly swarm: SwarmService,
    private readonly callbacks: CallbackService,
    private readonly landlords: LandlordCalls,
    private readonly signature: TwilioSignature,
  ) {}

  /** Twilio asks what to do with a call to the student line. */
  @Post('voice')
  @HttpCode(200)
  @Header('content-type', 'text/xml')
  async voice(
    @Headers('x-twilio-signature') signature: string | undefined,
    @Body() body: Record<string, string>,
  ): Promise<string> {
    if (!this.signature.isWebhookValid(signature, '/twilio/voice', body ?? {})) {
      throw new ForbiddenException();
    }
    const intake = await this.swarm.openIntake(body.From, body.CallSid);
    return 'refusal' in intake
      ? sayAndHangUpTwiml(intake.refusal)
      : conversationTwiml(this.signature.relayUrl, intake.legId, INTAKE_OPENING);
  }

  /** Twilio says how a call we placed ended. */
  @Post('status')
  @HttpCode(204)
  async status(
    @Headers('x-twilio-signature') signature: string | undefined,
    @Req() request: { originalUrl: string },
    @Query('leg') legId: string,
    @Body() body: Record<string, string>,
  ): Promise<void> {
    if (!this.signature.isWebhookValid(signature, request.originalUrl, body ?? {})) {
      throw new ForbiddenException();
    }
    // Each looks only at its own kind of call.
    await this.callbacks.callEnded(legId, body.CallStatus);
    await this.landlords.ended(legId, body.CallStatus);
  }

  /** Twilio says whether a person or a machine picked up a landlord's phone. */
  @Post('answered-by')
  @HttpCode(204)
  async answeredBy(
    @Headers('x-twilio-signature') signature: string | undefined,
    @Req() request: { originalUrl: string },
    @Query('leg') legId: string,
    @Body() body: Record<string, string>,
  ): Promise<void> {
    if (!this.signature.isWebhookValid(signature, request.originalUrl, body ?? {})) {
      throw new ForbiddenException();
    }
    await this.landlords.answeredBy(legId, body.AnsweredBy ?? '', body.CallSid);
  }
}
