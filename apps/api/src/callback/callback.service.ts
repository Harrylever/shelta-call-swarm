import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { CallOutcome } from '../call/student-conversation';
import { Config } from '../config';
import type { Offer, SearchRequest } from '../generated/prisma/client';
import { isComplete, type CompleteRequest } from '../intake/request';
import { RANK_LLM, type LlmClient } from '../llm/llm';
import { PrismaService } from '../prisma/prisma.service';
import { misfit, priceOf, rankOffers, type RankableOffer } from '../ranking/rank-offers';
import { SEARCH_QUEUE, type SearchJob } from '../swarm/queues';
import { conversationTwiml, sayAndHangUpTwiml } from '../twilio/conversation-twiml';
import { StudentPhone } from '../twilio/student-phone';
import { TwilioSignature } from '../twilio/twilio-signature';
import {
  callbackOpening,
  nothingFound,
  type CompleteChoice,
  type RoomOption,
} from './callback-conversation';

/** The student is rung once more if they miss the first call. */
const MAX_CALLBACKS = 2;
/** How Twilio reports a call that nobody answered. */
const MISSED = new Set(['no-answer', 'busy', 'failed', 'canceled']);

/** From the landlords' answers to the student hearing them. */
@Injectable()
export class CallbackService {
  private readonly logger = new Logger(CallbackService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly phone: StudentPhone,
    private readonly signature: TwilioSignature,
    private readonly config: Config,
    @Inject(RANK_LLM) private readonly llm: LlmClient,
    @InjectQueue(SEARCH_QUEUE) private readonly searchQueue: Queue<SearchJob>,
  ) {}

  /**
   * Ranks what the landlords offered and queues the callback. It is asked for
   * twice, when the last call ends and when time is up, and can be repeated
   * after a crash. Only one run gets to create the callback.
   */
  async rank(searchId: string): Promise<void> {
    const { count } = await this.prisma.searchRequest.updateMany({
      where: { id: searchId, status: { in: ['DIALING', 'NEGOTIATING', 'RANKING'] } },
      data: { status: 'RANKING' },
    });
    if (count > 0) {
      // A landlord not rung by now would be rung for nothing.
      await this.prisma.callLeg.updateMany({
        where: { searchRequestId: searchId, kind: 'LANDLORD', status: 'QUEUED' },
        data: { status: 'FAILED', endedAt: new Date() },
      });
      const { request, offers } = await this.load(searchId);
      const ranked = await rankOffers(this.llm, request, offers.map(toRankable), (error) =>
        this.logger.warn(`Search ${searchId} was ranked without the model: ${String(error)}`),
      );
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.searchRequest.updateMany({
          where: { id: searchId, status: 'RANKING' },
          data: { status: 'CALLING_BACK' },
        });
        if (claimed.count === 0) return;
        for (const [i, { id, reason }] of ranked.entries()) {
          await tx.offer.update({ where: { id }, data: { rank: i + 1, rankReason: reason } });
        }
        await tx.callLeg.create({ data: { searchRequestId: searchId, kind: 'STUDENT_CALLBACK' } });
      });
    }
    await this.queueCallback(searchId);
  }

  /** Rings the student. */
  async callBack(callLegId: string): Promise<void> {
    const [leg] = await this.prisma.callLeg.updateManyAndReturn({
      where: { id: callLegId, kind: 'STUDENT_CALLBACK', status: 'QUEUED' },
      data: { status: 'RINGING', startedAt: new Date() },
    });
    if (!leg) return;

    try {
      const { student } = await this.prisma.searchRequest.findUniqueOrThrow({
        where: { id: leg.searchRequestId },
        include: { student: true },
      });
      const { rooms, landlordsSpokenTo } = await this.roomsFor(leg.searchRequestId);
      const twiml = rooms.length
        ? conversationTwiml(
            this.signature.relayUrl,
            leg.id,
            callbackOpening(rooms, landlordsSpokenTo),
          )
        : sayAndHangUpTwiml(nothingFound(landlordsSpokenTo));
      const twilioCallSid = await this.phone.call(student.phone, twiml, leg.id);
      await this.prisma.callLeg.update({ where: { id: leg.id }, data: { twilioCallSid } });
    } catch (error) {
      this.logger.error(`Callback ${leg.id} could not be placed: ${String(error)}`);
      await this.callEnded(leg.id, 'failed');
    }
  }

  /** Twilio's last word on a callback. It may come twice. */
  async callEnded(callLegId: string, twilioStatus: string): Promise<void> {
    const missed = MISSED.has(twilioStatus);
    if (!missed && twilioStatus !== 'completed') return;

    // A callback that reached the socket is past ringing, and is closed there.
    const [leg] = await this.prisma.callLeg.updateManyAndReturn({
      where: { id: callLegId, kind: 'STUDENT_CALLBACK', status: 'RINGING' },
      data: {
        status: !missed ? 'COMPLETED' : twilioStatus === 'failed' ? 'FAILED' : 'NO_ANSWER',
        endedAt: new Date(),
      },
    });
    if (!leg) return;
    const searchId = leg.searchRequestId;

    if (!missed) {
      // Fine if all there was to say was that nothing was found. Otherwise the
      // student picked up and the conversation never started.
      const { rooms } = await this.roomsFor(searchId);
      return this.closeSearch(searchId, rooms.length ? 'FAILED' : 'DONE');
    }
    const callbacks = await this.prisma.callLeg.count({
      where: { searchRequestId: searchId, kind: 'STUDENT_CALLBACK' },
    });
    if (callbacks >= MAX_CALLBACKS) return this.closeSearch(searchId, 'FAILED');
    await this.prisma.callLeg.create({
      data: { searchRequestId: searchId, kind: 'STUDENT_CALLBACK' },
    });
    await this.queueCallback(searchId, this.config.get('CALLBACK_RETRY_MS', { infer: true }));
  }

  /** The rooms to read to the student, best first. */
  async roomsFor(searchId: string): Promise<{ rooms: RoomOption[]; landlordsSpokenTo: number }> {
    const { request, offers } = await this.load(searchId);
    const rooms = offers
      .filter((offer) => offer.rank !== null)
      .sort((a, b) => a.rank! - b.rank!)
      .map((offer): RoomOption => {
        const rankable = toRankable(offer);
        return {
          offerId: offer.id,
          landlordName: offer.listing.landlord.name,
          area: offer.listing.area,
          roomType: offer.listing.roomType,
          priceNgn: priceOf(offer)!,
          priceAgreed: offer.finalPriceNgn !== null,
          freeFrom: offer.vacant ? null : rankable.moveInDate,
          conditions: offer.conditions,
          inspectionSlots: offer.inspectionSlots as string[],
          fits: misfit(rankable, request) === null,
        };
      });
    return { rooms, landlordsSpokenTo: offers.length };
  }

  /** Records the inspection the student agreed to. Returns the goodbye. */
  async requestInspection(
    searchId: string,
    room: RoomOption,
    { time }: CompleteChoice,
  ): Promise<string> {
    await this.prisma.inspection.create({
      data: { searchRequestId: searchId, offerId: room.offerId, slotText: time },
    });
    return `Thank you. I have put in your request for ${time}. It is not booked until ${room.landlordName} confirms. Goodbye.`;
  }

  /** Any real conversation finishes the search, whether or not a room was chosen. */
  async conversationEnded(searchId: string, outcome: CallOutcome | null): Promise<void> {
    await this.closeSearch(searchId, outcome === 'failed' ? 'FAILED' : 'DONE');
  }

  private async closeSearch(searchId: string, status: 'DONE' | 'FAILED'): Promise<void> {
    await this.prisma.searchRequest.updateMany({
      where: { id: searchId, status: 'CALLING_BACK' },
      data: { status },
    });
  }

  private async queueCallback(searchId: string, delay = 0): Promise<void> {
    const leg = await this.prisma.callLeg.findFirst({
      where: { searchRequestId: searchId, kind: 'STUDENT_CALLBACK', status: 'QUEUED' },
    });
    if (!leg) return;
    await this.searchQueue.add(
      'call-back',
      { callLegId: leg.id },
      { jobId: leg.id, delay, removeOnComplete: true, removeOnFail: 100 },
    );
  }

  private async load(searchId: string) {
    const search = await this.prisma.searchRequest.findUniqueOrThrow({ where: { id: searchId } });
    const offers = await this.prisma.offer.findMany({
      where: { callLeg: { searchRequestId: searchId } },
      include: { listing: { include: { landlord: true } } },
      orderBy: { id: 'asc' },
    });
    return { request: requestOf(search), offers };
  }
}

function requestOf(search: SearchRequest): CompleteRequest {
  const request = {
    area: search.area,
    roomType: search.roomType as CompleteRequest['roomType'] | null,
    budgetMaxNgn: search.budgetMaxNgn,
    moveInBy: isoDate(search.moveInBy),
  };
  if (!isComplete(request)) throw new Error(`Search ${search.id} is incomplete`);
  return request;
}

const toRankable = (
  offer: Offer & { listing: { area: string; roomType: string } },
): RankableOffer => ({
  ...offer,
  area: offer.listing.area,
  roomType: offer.listing.roomType,
  moveInDate: isoDate(offer.moveInDate),
});

const isoDate = (date: Date | null) => date && date.toISOString().slice(0, 10);
