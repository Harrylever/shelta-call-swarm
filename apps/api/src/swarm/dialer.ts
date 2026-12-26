import { Inject, Injectable, Logger } from '@nestjs/common';
import type { TextCallResult } from '../call/text-call';
import type { Prisma } from '../generated/prisma/client';
import { LLM, type LlmClient } from '../llm/llm';
import { median } from '../median';
import { findPersona } from '../personas/personas';
import { PrismaService } from '../prisma/prisma.service';
import { liveCall } from '../sim/live';
import { lagosDate } from './lagos-date';

export type DialLeg = Prisma.CallLegGetPayload<{
  include: { searchRequest: true; landlord: { include: { listings: true } } };
}>;

/** Places one landlord call. The leg is already claimed, so this runs once. */
export abstract class Dialer {
  abstract dial(leg: DialLeg): Promise<void>;
}

/** Holds the call in text with the landlord's persona. Costs no call minutes. */
@Injectable()
export class TextDialer extends Dialer {
  private readonly logger = new Logger(TextDialer.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(LLM) private readonly llm: LlmClient,
  ) {
    super();
  }

  async dial({ id, landlord, searchRequest }: DialLeg): Promise<void> {
    if (!landlord?.isSimulated) throw new Error('Only simulated landlords can be called in text');
    if (!landlord.personaKey) {
      // The simulated number that never answers.
      await this.prisma.callLeg.update({
        where: { id },
        data: { status: 'NO_ANSWER', endedAt: new Date() },
      });
      return;
    }
    const { budgetMaxNgn, moveInBy } = searchRequest;
    if (budgetMaxNgn === null || moveInBy === null) throw new Error('The search is incomplete');

    await this.prisma.callLeg.update({ where: { id }, data: { status: 'IN_PROGRESS' } });
    const startedAt = Date.now();
    const result = await liveCall(this.llm, findPersona(landlord.personaKey), {
      budgetMaxNgn,
      moveInBy: moveInBy.toISOString().slice(0, 10),
      today: lagosDate(new Date()),
    });
    for (const error of result.extractionErrors) this.logger.warn(`Leg ${id}: ${error}`);
    await this.save(id, landlord.listings[0].id, result, startedAt);
  }

  private async save(id: string, listingId: string, result: TextCallResult, startedAt: number) {
    const { moveInDate, ...offer } = result.offer;
    await this.prisma.callLeg.update({
      where: { id },
      data: {
        status: 'COMPLETED',
        endedAt: new Date(),
        medianLatencyMs: median(
          result.turns.flatMap((turn) =>
            turn.speaker === 'caller' ? (turn.firstTokenMs ?? []) : [],
          ),
        ),
        utterances: {
          create: result.turns.map((turn, i) => ({
            speaker: turn.speaker === 'caller' ? ('AGENT' as const) : ('LANDLORD' as const),
            text: turn.text,
            // Text turns have no real times. These only keep them in order.
            at: new Date(startedAt + i),
          })),
        },
        offer: {
          create: { ...offer, moveInDate: moveInDate && new Date(moveInDate), listingId },
        },
      },
    });
  }
}
