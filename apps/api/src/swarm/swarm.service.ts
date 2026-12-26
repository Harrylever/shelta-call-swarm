import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { BoardFeed } from '../board/board-feed';
import type { Prisma } from '../generated/prisma/client';
import type { CallOutcome, StudentTurn } from '../call/student-conversation';
import { Config } from '../config';
import type { CompleteRequest } from '../intake/request';
import { median } from '../median';
import { PrismaService } from '../prisma/prisma.service';
import { canCallBack } from './caller';
import { callRefusal, chooseLandlords } from './choose-landlords';
import { DIAL_QUEUE, SEARCH_QUEUE, type DialJob, type SearchJob } from './queues';

const SWARMS_A_DAY = 20;
const SWARMS_A_DAY_PER_CALLER = 3;
const DAY_MS = 24 * 60 * 60 * 1_000;
/** Any fixed number: makes confirmations count the daily limits one at a time. */
const LIMIT_LOCK = 7_301;

const BUSY = 'Sorry, we are too busy to take more searches today. Please try again later. Goodbye.';
const TOO_MANY = 'You have used all your searches for today. Please call again tomorrow. Goodbye.';

@Injectable()
export class SwarmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly feed: BoardFeed,
    private readonly config: Config,
    @InjectQueue(DIAL_QUEUE) private readonly dialQueue: Queue<DialJob>,
    @InjectQueue(SEARCH_QUEUE) private readonly searchQueue: Queue<SearchJob>,
  ) {}

  /** Starts a student's intake call, or says why it cannot be taken. */
  async openIntake(
    from: string | undefined,
    twilioCallSid: string,
  ): Promise<{ legId: string } | { refusal: string }> {
    if (!canCallBack(from)) {
      return {
        refusal:
          'Sorry, I would need to call you back, and I cannot ring this number. Please call from a US, Canadian or Nigerian number that is not hidden. Goodbye.',
      };
    }
    // Twilio repeats a webhook it got no answer to.
    const existing = await this.prisma.callLeg.findUnique({ where: { twilioCallSid } });
    if (existing) return { legId: existing.id };

    const student = await this.prisma.student.upsert({
      where: { phone: from },
      create: { phone: from },
      update: {},
    });
    const refusal = await this.limitReached(this.prisma, student.id);
    if (refusal) return { refusal };

    const { callLegs } = await this.prisma.searchRequest.create({
      data: {
        studentId: student.id,
        callLegs: { create: { kind: 'STUDENT_INTAKE', twilioCallSid, status: 'RINGING' } },
      },
      include: { callLegs: true },
    });
    return { legId: callLegs[0].id };
  }

  /** Claims a student's call for one socket. Null if it is unknown or already taken. */
  async claimStudentCall(
    legId: string,
    twilioCallSid: string,
  ): Promise<{ searchId: string; kind: 'STUDENT_INTAKE' | 'STUDENT_CALLBACK' } | null> {
    const [leg] = await this.prisma.callLeg.updateManyAndReturn({
      where: {
        id: legId,
        status: 'RINGING',
        kind: { in: ['STUDENT_INTAKE', 'STUDENT_CALLBACK'] },
        // A callback can be picked up before its SID is saved.
        OR: [{ twilioCallSid }, { twilioCallSid: null, kind: 'STUDENT_CALLBACK' }],
      },
      data: { status: 'IN_PROGRESS', startedAt: new Date() },
    });
    if (!leg || leg.kind === 'LANDLORD') return null;
    this.feed.changed(leg.searchRequestId);
    return { searchId: leg.searchRequestId, kind: leg.kind };
  }

  /** Queues the landlord calls the student agreed to. Returns what to tell them. */
  async startCalls(searchId: string, request: CompleteRequest): Promise<string> {
    const now = new Date();
    const candidates = await this.prisma.landlord.findMany({
      where: { optedOutAt: null },
      include: { listings: true },
      orderBy: { createdAt: 'asc' },
    });
    const chosen = chooseLandlords(candidates, request);
    const callable = chosen.filter((landlord) => callRefusal(landlord, now) === null);
    if (callable.length === 0) {
      return chosen.some((landlord) => callRefusal(landlord, now) === 'outside calling hours')
        ? 'Landlords can only be called between 8 in the morning and 8 in the evening. Please call again then. Goodbye.'
        : 'Sorry, I have no landlord to call for that kind of room right now. Goodbye.';
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LIMIT_LOCK})`;
      const { studentId } = await tx.searchRequest.findUniqueOrThrow({ where: { id: searchId } });
      const refusal = await this.limitReached(tx, studentId);
      if (refusal) return { refusal };

      await tx.searchRequest.update({
        where: { id: searchId },
        data: {
          ...request,
          moveInBy: new Date(request.moveInBy),
          status: 'DIALING',
          dialedAt: now,
          student: { update: { consentAt: now } },
        },
      });
      const legs = await tx.callLeg.createManyAndReturn({
        data: callable.map((landlord) => ({
          searchRequestId: searchId,
          landlordId: landlord.id,
          kind: 'LANDLORD' as const,
        })),
      });
      return { legs };
    });
    if (result.refusal !== undefined) return result.refusal;
    this.feed.changed(searchId);

    try {
      // First, so that no search can be dialled and then forgotten.
      await this.queueRanking(searchId, this.config.get('RANK_AFTER_MS', { infer: true }));
      await this.dialQueue.addBulk(
        result.legs.map((leg) => ({
          name: 'dial',
          data: { callLegId: leg.id },
          // Once only: trying again could ring a landlord twice.
          opts: { jobId: leg.id, attempts: 1, removeOnComplete: true, removeOnFail: 100 },
        })),
      );
    } catch (error) {
      await this.prisma.callLeg.updateMany({
        where: { searchRequestId: searchId, status: 'QUEUED' },
        data: { status: 'FAILED' },
      });
      await this.prisma.searchRequest.update({
        where: { id: searchId },
        data: { status: 'FAILED' },
      });
      throw error;
    }
    return 'Thank you. I am calling landlords now, and I will call you back on this number in about five minutes. Goodbye.';
  }

  /** Ranks early once every landlord call is over. */
  async landlordCallEnded(searchId: string): Promise<void> {
    const open = await this.prisma.callLeg.count({
      where: {
        searchRequestId: searchId,
        kind: 'LANDLORD',
        status: { in: ['QUEUED', 'RINGING', 'IN_PROGRESS'] },
      },
    });
    if (open === 0) await this.queueRanking(searchId, 0);
  }

  private async queueRanking(searchId: string, delay: number): Promise<void> {
    await this.searchQueue.add(
      'rank',
      { searchId },
      {
        jobId: `${delay ? 'deadline' : 'early'}-${searchId}`,
        delay,
        attempts: 3,
        backoff: { type: 'fixed', delay: 2_000 },
        removeOnComplete: true,
        removeOnFail: 100,
      },
    );
  }

  /** Saves what was said on a student's call. */
  async saveStudentCall(
    legId: string,
    outcome: CallOutcome | null,
    turns: readonly StudentTurn[],
    latenciesMs: readonly number[],
  ): Promise<void> {
    const { searchRequestId } = await this.prisma.callLeg.update({
      where: { id: legId },
      data: {
        status: outcome === 'failed' ? 'FAILED' : 'COMPLETED',
        endedAt: new Date(),
        medianLatencyMs: median(latenciesMs),
        utterances: {
          create: turns.map(({ speaker, text, at, interrupted }) => ({
            speaker: speaker === 'agent' ? ('AGENT' as const) : ('STUDENT' as const),
            text,
            at,
            interrupted,
          })),
        },
      },
    });
    this.feed.changed(searchRequestId);
  }

  /** Fails a search that is still in intake, since no calls were started for it. */
  async intakeEnded(searchId: string): Promise<void> {
    await this.prisma.searchRequest.updateMany({
      where: { id: searchId, status: 'INTAKE' },
      data: { status: 'FAILED' },
    });
    this.feed.changed(searchId);
  }

  private async limitReached(
    db: PrismaService | Prisma.TransactionClient,
    studentId: string,
  ): Promise<string | null> {
    const dialedAt = { gt: new Date(Date.now() - DAY_MS) };
    const own = await db.searchRequest.count({ where: { studentId, dialedAt } });
    if (own >= SWARMS_A_DAY_PER_CALLER) return TOO_MANY;
    const all = await db.searchRequest.count({ where: { dialedAt } });
    return all >= SWARMS_A_DAY ? BUSY : null;
  }
}
