import { Inject, Injectable, Logger } from '@nestjs/common';
import { BoardFeed } from '../board/board-feed';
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
    private readonly feed: BoardFeed,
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
    this.feed.changed(searchRequest.id);

    // Saved in order while the call goes on, without holding it up.
    let saving = Promise.resolve();
    const save = (write: () => Promise<unknown>) => {
      saving = saving.then(async () => {
        await write();
        this.feed.changed(searchRequest.id);
      });
      saving.catch(() => undefined);
    };
    const latencies: number[] = [];
    const listingId = landlord.listings[0].id;

    const result = await liveCall(
      this.llm,
      findPersona(landlord.personaKey),
      {
        budgetMaxNgn,
        moveInBy: moveInBy.toISOString().slice(0, 10),
        today: lagosDate(new Date()),
      },
      {
        onTurn: (turn) => {
          const at = new Date();
          const byAgent = turn.speaker === 'caller';
          if (byAgent && turn.firstTokenMs !== undefined) latencies.push(turn.firstTokenMs);
          const medianLatencyMs = median(latencies);
          save(() =>
            this.prisma.callLeg.update({
              where: { id },
              data: {
                medianLatencyMs,
                utterances: {
                  create: { speaker: byAgent ? 'AGENT' : 'LANDLORD', text: turn.text, at },
                },
              },
            }),
          );
        },
        onOffer: ({ moveInDate, ...rest }) => {
          const offer = { ...rest, moveInDate: moveInDate && new Date(moveInDate) };
          save(() =>
            this.prisma.offer.upsert({
              where: { callLegId: id },
              create: { ...offer, callLegId: id, listingId },
              update: offer,
            }),
          );
        },
      },
    );
    for (const error of result.extractionErrors) this.logger.warn(`Leg ${id}: ${error}`);
    await saving;
    await this.prisma.callLeg.update({
      where: { id },
      data: { status: 'COMPLETED', endedAt: new Date() },
    });
  }
}
