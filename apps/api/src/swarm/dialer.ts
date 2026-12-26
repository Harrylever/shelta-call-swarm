import { Inject, Injectable, Logger } from '@nestjs/common';
import { BoardFeed } from '../board/board-feed';
import { LLM, type LlmClient } from '../llm/llm';
import { findPersona } from '../personas/personas';
import { PrismaService } from '../prisma/prisma.service';
import { liveCall } from '../sim/live';
import { isFictional } from '../twilio/phone';
import { briefFor, type DialLeg } from './dial-leg';
import { LandlordCalls } from './landlord-calls';
import { LandlordRecord } from './landlord-record';

/** Holds the call in text with the landlord's persona. Costs no call minutes. */
@Injectable()
export class TextDialer {
  private readonly logger = new Logger(TextDialer.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly feed: BoardFeed,
    @Inject(LLM) private readonly llm: LlmClient,
  ) {}

  async dial(leg: DialLeg): Promise<void> {
    const { id, searchRequestId: searchId } = leg;
    const { landlord, listing, brief } = briefFor(leg);
    if (!landlord.isSimulated) throw new Error('Only simulated landlords can be called in text');
    if (!landlord.personaKey) {
      // The simulated number that never answers.
      await this.prisma.callLeg.update({
        where: { id },
        data: { status: 'NO_ANSWER', endedAt: new Date() },
      });
      return;
    }

    await this.prisma.callLeg.update({ where: { id }, data: { status: 'IN_PROGRESS' } });
    this.feed.changed(searchId);
    const record = new LandlordRecord(this.prisma, this.feed, {
      id,
      searchId,
      landlordId: landlord.id,
      listingId: listing.id,
    });
    const result = await liveCall(this.llm, findPersona(landlord.personaKey), brief, {
      onTurn: (turn) => record.turn(turn),
      onOffer: (offer) => record.offer(offer),
    });
    for (const error of result.extractionErrors) this.logger.warn(`Leg ${id}: ${error}`);
    await record.close('COMPLETED');
  }
}

/** Places one landlord call. The leg is already claimed, so this runs once. */
@Injectable()
export class Dialer {
  constructor(
    private readonly text: TextDialer,
    private readonly phone: LandlordCalls,
  ) {}

  /** A call in text is over when this returns. One by phone has only started to ring. */
  async dial(leg: DialLeg): Promise<void> {
    if (leg.landlord && isFictional(leg.landlord.phone)) await this.text.dial(leg);
    else await this.phone.ring(leg);
  }
}
