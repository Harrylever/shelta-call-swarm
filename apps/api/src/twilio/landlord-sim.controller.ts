import {
  Body,
  Controller,
  ForbiddenException,
  Header,
  Headers,
  HttpCode,
  Post,
} from '@nestjs/common';
import { Config } from '../config';
import { findPersona } from '../personas/personas';
import { PrismaService } from '../prisma/prisma.service';
import { rejectTwiml, simulatedLandlordTwiml } from './conversation-twiml';
import { TwilioSignature } from './twilio-signature';

/** Answers the simulated landlords' own numbers. */
@Controller('landlord-sim')
export class LandlordSimController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signature: TwilioSignature,
    private readonly config: Config,
  ) {}

  @Post('voice')
  @HttpCode(200)
  @Header('content-type', 'text/xml')
  async voice(
    @Headers('x-twilio-signature') signature: string | undefined,
    @Body() body: Record<string, string>,
  ): Promise<string> {
    if (!this.signature.isWebhookValid(signature, '/landlord-sim/voice', body ?? {})) {
      throw new ForbiddenException();
    }
    // Only Shelta may ring them: anyone else would be running up the bill.
    if (body.From !== this.config.get('TWILIO_PHONE_NUMBER', { infer: true })) return rejectTwiml();
    const landlord = await this.prisma.landlord.findFirst({
      where: { phone: body.To, isSimulated: true },
    });
    // One has no persona, and never answers.
    if (!landlord?.personaKey) return rejectTwiml();
    return simulatedLandlordTwiml(
      this.signature.simulatedRelayUrl,
      findPersona(landlord.personaKey),
    );
  }
}
