import { Injectable, NotFoundException, type BeforeApplicationShutdown } from '@nestjs/common';
import {
  asyncScheduler,
  concatMap,
  interval,
  merge,
  Subject,
  takeUntil,
  throttleTime,
  type Observable,
} from 'rxjs';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { misfit, missingFrom, priceOf } from '../ranking/rank-offers';
import { requestOf, toRankable } from '../ranking/stored-offers';
import { listingFor } from '../swarm/choose-landlords';
import { BoardFeed } from './board-feed';
import type { BoardAsk, BoardCall, BoardState, BoardSummary } from './board-state';

/** Several changes at once make one update. */
const UPDATE_EVERY_MS = 120;
/** Keeps the connection open, and puts a board right if it missed something. */
const REFRESH_EVERY_MS = 15_000;
const RECENT = 5;

const include = {
  callLegs: {
    include: {
      landlord: { include: { listings: true } },
      utterances: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
      offer: { include: { listing: true } },
    },
    orderBy: { id: 'asc' },
  },
  inspections: {
    include: { offer: { include: { listing: { include: { landlord: true } } } } },
    orderBy: { createdAt: 'desc' },
    take: 1,
  },
} satisfies Prisma.SearchRequestInclude;
type Search = Prisma.SearchRequestGetPayload<{ include: typeof include }>;

@Injectable()
export class BoardService implements BeforeApplicationShutdown {
  private readonly closing = new Subject<void>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly feed: BoardFeed,
  ) {}

  async state(id: string): Promise<BoardState> {
    const search = await this.prisma.searchRequest.findUnique({ where: { id }, include });
    if (!search) throw new NotFoundException('No such search');
    return toBoardState(search);
  }

  /** The whole state each time, so a viewer who missed an update is never wrong for long. */
  async follow(id: string): Promise<Observable<BoardState>> {
    if (!(await this.prisma.searchRequest.findUnique({ where: { id }, select: { id: true } }))) {
      throw new NotFoundException('No such search');
    }
    return merge(this.feed.watch(id), interval(REFRESH_EVERY_MS)).pipe(
      throttleTime(UPDATE_EVERY_MS, asyncScheduler, { leading: true, trailing: true }),
      concatMap(() => this.state(id)),
      takeUntil(this.closing),
    );
  }

  /** The latest swarms anyone may watch: those that called simulated landlords only. */
  async recent(): Promise<BoardSummary[]> {
    const searches = await this.prisma.searchRequest.findMany({
      where: {
        dialedAt: { not: null },
        callLegs: {
          some: { kind: 'LANDLORD' },
          none: { landlord: { isSimulated: false } },
        },
      },
      include: {
        callLegs: {
          where: { kind: 'LANDLORD' },
          include: { offer: { include: { listing: true } } },
        },
      },
      orderBy: { dialedAt: 'desc' },
      take: RECENT,
    });
    return searches.map((search) => {
      const ask = requestOf(search);
      return {
        id: search.id,
        status: search.status,
        ask,
        dialedAt: search.dialedAt!.toISOString(),
        calls: search.callLegs.length,
        prices: search.callLegs.flatMap(({ status, offer }) => {
          const ngn = offer && priceOf(offer);
          if (status !== 'COMPLETED' || !ngn) return [];
          const rankable = toRankable(offer);
          return { ngn, fits: !missingFrom(rankable) && !misfit(rankable, ask) };
        }),
      };
    });
  }

  beforeApplicationShutdown() {
    this.closing.next();
  }
}

function toBoardState(search: Search): BoardState {
  // Complete from the moment the student agrees, which is when it is saved.
  const ask = search.dialedAt && requestOf(search);
  const callbacks = search.callLegs.filter((leg) => leg.kind === 'STUDENT_CALLBACK');
  const callback = callbacks.at(-1);
  const [inspection] = search.inspections;
  return {
    id: search.id,
    status: search.status,
    ask,
    dialedAt: search.dialedAt?.toISOString() ?? null,
    calledBackAt: callbacks[0]?.startedAt?.toISOString() ?? null,
    now: new Date().toISOString(),
    calls: search.callLegs
      .filter((leg) => leg.kind === 'LANDLORD')
      .map((leg) => toBoardCall(leg, ask)),
    callback: callback
      ? {
          status: callback.status,
          attempt: callbacks.length,
          medianLatencyMs: callback.medianLatencyMs,
        }
      : null,
    inspection: inspection
      ? {
          callId: inspection.offer.callLegId,
          landlord: inspection.offer.listing.landlord.name,
          time: inspection.slotText,
        }
      : null,
  };
}

function toBoardCall(leg: Search['callLegs'][number], ask: BoardAsk | null): BoardCall {
  const { landlord, offer } = leg;
  const rooms = landlord?.listings ?? [];
  const listing = offer?.listing ?? (ask ? listingFor(rooms, ask) : rooms[0]);
  const rankable = offer && toRankable(offer);
  return {
    id: leg.id,
    landlord: landlord?.name ?? 'Landlord',
    simulated: landlord?.isSimulated ?? false,
    area: listing?.area ?? null,
    roomType: listing?.roomType ?? null,
    status: leg.status,
    medianLatencyMs: leg.medianLatencyMs,
    lines: leg.utterances.map(({ speaker, text, interrupted }) => ({
      speaker: speaker === 'AGENT' ? 'agent' : 'landlord',
      text,
      interrupted,
    })),
    offer: rankable && {
      vacant: rankable.vacant,
      askingPriceNgn: rankable.askingPriceNgn,
      finalPriceNgn: rankable.finalPriceNgn,
      moveInDate: rankable.moveInDate,
      conditions: rankable.conditions,
    },
    problem:
      leg.status !== 'COMPLETED' || !ask
        ? null
        : rankable
          ? (missingFrom(rankable) ?? misfit(rankable, ask))
          : 'Nothing was offered.',
    rank: offer?.rank ?? null,
    rankReason: offer?.rankReason ?? null,
  };
}
