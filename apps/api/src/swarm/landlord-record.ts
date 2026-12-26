import { randomUUID } from 'node:crypto';
import type { BoardFeed } from '../board/board-feed';
import type { Offer } from '../call/offer';
import type { Turn } from '../call/text-call';
import type { CallLegStatus } from '../generated/prisma/client';
import { median } from '../median';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Saves a landlord call while it goes on, and tells the board. Writes happen in
 * order and never hold the call up.
 */
export class LandlordRecord {
  private saving: Promise<void> = Promise.resolve();
  private readonly latenciesMs: number[] = [];
  private readonly lineIds = new Map<Turn, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly feed: BoardFeed,
    private readonly leg: {
      id: string;
      searchId: string;
      landlordId: string;
      listingId: string;
    },
  ) {}

  turn(turn: Turn & { at?: Date; interrupted?: boolean }): void {
    const byAgent = turn.speaker === 'caller';
    if (byAgent && turn.firstTokenMs !== undefined) this.latenciesMs.push(turn.firstTokenMs);
    const id = randomUUID();
    this.lineIds.set(turn, id);
    const line = {
      id,
      speaker: byAgent ? ('AGENT' as const) : ('LANDLORD' as const),
      text: turn.text,
      at: turn.at ?? new Date(),
      interrupted: turn.interrupted ?? false,
    };
    const medianLatencyMs = median(this.latenciesMs);
    this.save(() =>
      this.prisma.callLeg.update({
        where: { id: this.leg.id },
        data: { medianLatencyMs, utterances: { create: line } },
      }),
    );
  }

  /** The landlord cut in on a turn that is already saved. */
  turnCut(turn: Turn): void {
    const { text } = turn;
    this.save(() =>
      this.prisma.utterance.update({
        where: { id: this.lineIds.get(turn) },
        data: { text, interrupted: true },
      }),
    );
  }

  offer({ moveInDate, ...rest }: Offer): void {
    const offer = { ...rest, moveInDate: moveInDate && new Date(moveInDate) };
    const { id: callLegId, listingId } = this.leg;
    this.save(() =>
      this.prisma.offer.upsert({
        where: { callLegId },
        create: { ...offer, callLegId, listingId },
        update: offer,
      }),
    );
  }

  /** Simulated landlords stay on the list, whatever they say. */
  doNotCall(): void {
    this.save(() =>
      this.prisma.landlord.updateMany({
        where: { id: this.leg.landlordId, isSimulated: false },
        data: { optedOutAt: new Date() },
      }),
    );
  }

  /** Closes the call, unless it was already found to be voicemail. */
  async close(status: CallLegStatus): Promise<void> {
    let failure: unknown;
    await this.saving.catch((error: unknown) => (failure = error));
    await this.prisma.callLeg.updateMany({
      where: { id: this.leg.id, status: 'IN_PROGRESS' },
      data: { status: failure ? 'FAILED' : status, endedAt: new Date() },
    });
    this.feed.changed(this.leg.searchId);
    if (failure) throw failure as Error;
  }

  private save(write: () => Promise<unknown>): void {
    this.saving = this.saving.then(async () => {
      await write();
      this.feed.changed(this.leg.searchId);
    });
    this.saving.catch(() => undefined);
  }
}
