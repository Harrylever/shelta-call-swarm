import { Body, Controller, ForbiddenException, Header, Headers, HttpCode, Post } from '@nestjs/common';
import { twiml } from 'twilio';
import { INTAKE_OPENING } from '../intake/intake-conversation';
import { SwarmService } from '../swarm/swarm.service';
import { TwilioSignature } from './twilio-signature';

/** Local words that speech-to-text would otherwise miss. */
const HINTS =
  'FUTMinna, Minna, Gidan Kwano, Bosso, Tunga, Chanchaga, self-con, self-contained, room and parlour, naira, caretaker';

@Controller('twilio')
export class TwilioController {
  constructor(
    private readonly swarm: SwarmService,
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
    const response = new twiml.VoiceResponse();
    const intake = await this.swarm.openIntake(body.From, body.CallSid);
    if ('refusal' in intake) {
      response.say(intake.refusal);
      response.hangup();
    } else {
      response
        .connect()
        .conversationRelay({
          url: this.signature.relayUrl,
          welcomeGreeting: INTAKE_OPENING,
          hints: HINTS,
        })
        .parameter({ name: 'legId', value: intake.legId });
    }
    return response.toString();
  }
}
