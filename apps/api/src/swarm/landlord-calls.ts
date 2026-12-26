import { Inject, Injectable, Logger } from '@nestjs/common';
import { BoardFeed } from '../board/board-feed';
import { LiveCall, type LiveCallEnd } from '../call/live-call';
import { buildOpening } from '../call/negotiator';
import { llmCaller, llmExtractor } from '../call/speakers';
import { LLM, type LlmClient } from '../llm/llm';
import { PrismaService } from '../prisma/prisma.service';
import { conversationTwiml } from '../twilio/conversation-twiml';
import { Phone } from '../twilio/phone';
import { missedStatus } from '../twilio/call-status';
import { TwilioSignature } from '../twilio/twilio-signature';
import { briefFor, type DialLeg } from './dial-leg';
import { LandlordRecord } from './landlord-record';
import { SwarmService } from './swarm.service';

/** Landlord calls over the phone, from the ringing to the hang-up. */
@Injectable()
export class LandlordCalls {
  private readonly logger = new Logger(LandlordCalls.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly feed: BoardFeed,
    private readonly phone: Phone,
    private readonly signature: TwilioSignature,
    private readonly swarm: SwarmService,
    @Inject(LLM) private readonly llm: LlmClient,
  ) {}

  /** Rings a landlord, and returns before they pick up. */
  async ring(leg: DialLeg): Promise<void> {
    const { landlord, brief } = briefFor(leg);
    const twilioCallSid = await this.phone.callLandlord(
      landlord.phone,
      // The landlord has to hear that this is an AI, even if they say hello over it.
      conversationTwiml(this.signature.relayUrl, leg.id, buildOpening(brief), {
        interruptible: false,
      }),
      leg.id,
      // A simulated landlord sounds like a machine because it is one.
      { detectVoicemail: !landlord.isSimulated },
    );
    await this.prisma.callLeg.update({ where: { id: leg.id }, data: { twilioCallSid } });
  }

  /** The landlord picked up, and the leg is claimed. */
  async pickedUp(legId: string, say: (text: string, last: boolean) => void) {
    const leg = await this.prisma.callLeg.findUniqueOrThrow({
      where: { id: legId },
      include: { searchRequest: true, landlord: { include: { listings: true } } },
    });
    const { landlord, listing, brief } = briefFor(leg);
    const record = new LandlordRecord(this.prisma, this.feed, {
      id: legId,
      searchId: leg.searchRequestId,
      landlordId: landlord.id,
      listingId: listing.id,
    });
    const call = new LiveCall({
      self: 'caller',
      opening: buildOpening(brief),
      reply: llmCaller(this.llm, brief),
      extract: llmExtractor(this.llm, brief.today),
      say,
      onTurn: (turn) => record.turn(turn),
      onTurnCut: (turn) => record.turnCut(turn),
      onOffer: (offer) => record.offer(offer),
      onDoNotCall: () => record.doNotCall(),
      onError: (error) => this.logger.warn(`Leg ${legId}: ${String(error)}`),
    });
    const close = async (end: LiveCallEnd | null) => {
      call.hangUp();
      await call.settled();
      try {
        await record.close(end === 'failed' ? 'FAILED' : 'COMPLETED');
      } finally {
        await this.swarm.landlordCallEnded(leg.searchRequestId);
      }
    };
    return { call, close };
  }

  /** Twilio's last word on a call. One that reached the socket is closed there. */
  async ended(legId: string, twilioStatus: string): Promise<void> {
    const status = twilioStatus === 'completed' ? 'FAILED' : missedStatus(twilioStatus);
    if (status) await this.stop(legId, status, ['RINGING']);
  }

  /** Twilio has worked out who picked up. */
  async answeredBy(legId: string, answeredBy: string, callSid: string): Promise<void> {
    if (!/^(machine|fax)/.test(answeredBy)) return;
    if (!(await this.stop(legId, 'VOICEMAIL', ['RINGING', 'IN_PROGRESS']))) return;
    await this.phone.hangUp(callSid);
  }

  private async stop(
    id: string,
    status: 'FAILED' | 'NO_ANSWER' | 'VOICEMAIL',
    from: Array<'RINGING' | 'IN_PROGRESS'>,
  ): Promise<boolean> {
    const [leg] = await this.prisma.callLeg.updateManyAndReturn({
      where: { id, kind: 'LANDLORD', status: { in: from } },
      data: { status, endedAt: new Date() },
    });
    if (!leg) return false;
    this.feed.changed(leg.searchRequestId);
    await this.swarm.landlordCallEnded(leg.searchRequestId);
    return true;
  }
}
