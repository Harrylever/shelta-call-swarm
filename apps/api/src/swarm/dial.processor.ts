import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { BoardFeed } from '../board/board-feed';
import { PrismaService } from '../prisma/prisma.service';
import { callRefusal } from './choose-landlords';
import { Dialer } from './dialer';
import { DIAL_QUEUE, type DialJob } from './queues';
import { SwarmService } from './swarm.service';

/** Twilio starts one call a second unless the account is raised. */
@Processor(DIAL_QUEUE, { concurrency: 8, limiter: { max: 1, duration: 1_000 } })
export class DialProcessor extends WorkerHost {
  private readonly logger = new Logger(DialProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly feed: BoardFeed,
    private readonly dialer: Dialer,
    private readonly swarm: SwarmService,
  ) {
    super();
  }

  async process({ data: { callLegId: id } }: Job<DialJob>): Promise<void> {
    // BullMQ can run a job again after a crash. Only the first run gets the leg.
    const { count } = await this.prisma.callLeg.updateMany({
      where: { id, status: 'QUEUED' },
      data: { status: 'RINGING', startedAt: new Date() },
    });
    if (count === 0) return;

    const leg = await this.prisma.callLeg.findUniqueOrThrow({
      where: { id },
      include: { searchRequest: true, landlord: { include: { listings: true } } },
    });
    await this.prisma.searchRequest.updateMany({
      where: {
        id: leg.searchRequestId,
        status: 'DIALING',
        callLegs: { none: { status: 'QUEUED' } },
      },
      data: { status: 'NEGOTIATING' },
    });

    this.feed.changed(leg.searchRequestId);

    try {
      // Checked again: the landlord may have opted out since the leg was queued.
      const refusal = leg.landlord ? callRefusal(leg.landlord, new Date()) : 'no landlord';
      if (refusal) throw new Error(`Not called: ${refusal}`);
      await this.dialer.dial(leg);
    } catch (error) {
      this.logger.error(`Leg ${id} failed: ${String(error)}`);
      await this.prisma.callLeg.update({
        where: { id },
        data: { status: 'FAILED', endedAt: new Date() },
      });
    }
    this.feed.changed(leg.searchRequestId);
    // Does nothing while any landlord is still on the phone.
    await this.swarm.landlordCallEnded(leg.searchRequestId);
  }
}
