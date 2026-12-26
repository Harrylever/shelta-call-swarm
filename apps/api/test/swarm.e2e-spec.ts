import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaPg } from '@prisma/adapter-pg';
import { Test } from '@nestjs/testing';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { getExpectedTwilioSignature } from 'twilio/lib/webhooks/webhooks';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module';
import type { BoardState } from '../src/board/board-state';
import { seedSimulatedLandlords } from '../src/dev/seed';
import { PrismaClient } from '../src/generated/prisma/client';
import { LLM, RANK_LLM, type ChatRequest, type LlmClient } from '../src/llm/llm';
import { PrismaService } from '../src/prisma/prisma.service';
import { Dialer } from '../src/swarm/dialer';
import { Phone } from '../src/twilio/phone';

const PUBLIC_URL = process.env.PUBLIC_URL!;
const TOKEN = process.env.TWILIO_AUTH_TOKEN!;
const ASK = 'A self-con in Bosso, 250k, by the end of March 2099';

/** Stands in for the model on both sides of every call. */
class FakeLlm implements LlmClient {
  /** While set, the agent never answers Mrs Okafor's price. */
  stall?: Promise<void>;

  async *stream({ messages }: ChatRequest) {
    const { content } = messages[0];
    if (content.startsWith('You are Mrs Okafor')) {
      yield this.stall ? 'It is free, 240 thousand.' : 'Goodbye. <END>';
      return;
    }
    if (messages.at(-1)!.content === 'It is free, 240 thousand.') await this.stall;
    if (content.startsWith('You are Alhaji Musa')) {
      yield 'It is free, 240 thousand. Come on Saturday. <END>';
      return;
    }
    yield content.includes('intake') ? 'Tell me more.' : 'Goodbye. <END>';
  }
  json({ messages }: ChatRequest) {
    const said = messages[1].content;
    if (said.includes(`STUDENT: ${ASK}`)) {
      return Promise.resolve({
        area: 'Bosso',
        roomType: 'self-con',
        budgetMaxNgn: 250_000,
        moveInBy: '2099-03-31',
      });
    }
    if (said.includes('LANDLORD: It is free, 240')) {
      return Promise.resolve({
        vacant: true,
        askingPriceNgn: 240_000,
        inspectionSlots: ['Saturday'],
      });
    }
    if (said.includes('STUDENT: The first one')) {
      return Promise.resolve({ option: 1, time: 'Saturday' });
    }
    return Promise.resolve(said.includes('STUDENT: Yes') ? { agreed: true } : {});
  }
}

let app: NestExpressApplication;
let prisma: PrismaService;
let port: number;
const llm = new FakeLlm();
/** What would have been rung, newest last. */
const rung: Ring[] = [];
const landlordsRung: Array<Ring & { detectVoicemail: boolean }> = [];
const hungUp: string[] = [];
interface Ring {
  to: string;
  twiml: string;
  legId: string;
}

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(LLM)
    .useValue(llm)
    .overrideProvider(RANK_LLM)
    .useValue(llm)
    .overrideProvider(Phone)
    .useValue({
      callStudent: (to: string, twiml: string, legId: string) => {
        rung.push({ to, twiml, legId });
        return Promise.resolve(`CA-back-${legId}`);
      },
      callLandlord: (to: string, twiml: string, legId: string, options: { detectVoicemail: boolean }) => {
        landlordsRung.push({ to, twiml, legId, ...options });
        return Promise.resolve(`CA-out-${legId}`);
      },
      hangUp: (callSid: string) => {
        hungUp.push(callSid);
        return Promise.resolve();
      },
    })
    .compile();
  app = module.createNestApplication<NestExpressApplication>();
  await app.listen(0);
  port = (app.getHttpServer().address() as AddressInfo).port;
  prisma = app.get(PrismaService);
});

beforeEach(async () => {
  rung.length = landlordsRung.length = hungUp.length = 0;
  await prisma.$executeRaw`TRUNCATE "Student", "Landlord" CASCADE`;
  await seedSimulatedLandlords(prisma);
});

const sign = (url: string, params = {}) => getExpectedTwilioSignature(TOKEN, url, params);

function post(path: string, params: Record<string, string>, signature?: string) {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'x-twilio-signature': signature ?? sign(PUBLIC_URL + path, params) },
    body: new URLSearchParams(params),
  });
}

function dialIn(from: string, callSid: string, signature?: string) {
  const params = { From: from, To: '+12025550100', CallSid: callSid };
  return post('/twilio/voice', params, signature);
}

/** Dials in and connects the way Twilio does. */
async function call(from: string, callSid: string) {
  return connect(await (await dialIn(from, callSid)).text(), callSid);
}

async function connect(twiml: string, callSid: string, path = '/relay') {
  const [, name, value] = /name="([^"]+)" value="([^"]+)"/.exec(twiml)!;
  expect(twiml).toContain(`url="wss://swarm.example.com${path}"`);

  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, {
    headers: { 'x-twilio-signature': sign(`wss://swarm.example.com${path}`) },
  });
  const inbox: Array<Record<string, unknown>> = [];
  socket.on('message', (data) => inbox.push(JSON.parse(String(data)) as Record<string, unknown>));
  await once(socket, 'open');
  const send = (message: object) => socket.send(JSON.stringify(message));
  send({ type: 'setup', callSid, customParameters: { [name]: value } });

  return {
    socket,
    inbox,
    send,
    async say(voicePrompt: string) {
      inbox.length = 0;
      send({ type: 'prompt', voicePrompt, lang: 'en-US', last: true });
      await until(() => inbox.some((message) => message.last === true));
      return inbox.map((message) => message.token ?? '').join('');
    },
  };
}

/** Follows a board the way a browser does. */
async function watch(id: string) {
  const stop = new AbortController();
  const response = await fetch(`http://127.0.0.1:${port}/swarms/${id}/events`, {
    signal: stop.signal,
  });
  expect(response.headers.get('content-type')).toContain('text/event-stream');
  const states: BoardState[] = [];
  void (async () => {
    let buffered = '';
    for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
      const events = (buffered + text).split('\n\n');
      buffered = events.pop()!;
      for (const event of events) {
        const data = /^data: (.*)$/m.exec(event)?.[1];
        if (data) states.push(JSON.parse(data) as BoardState);
      }
    }
  })().catch(() => undefined);
  return { states, stop: () => stop.abort() };
}

async function until(done: () => boolean | Promise<boolean>) {
  for (const deadline = Date.now() + 15_000; Date.now() < deadline; ) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Timed out');
}

it('one call creates a search and dials every simulated landlord, one a second', async () => {
  const student = await call('+12025550123', 'CA1');
  expect(await student.say('Hello')).toBe('Tell me more.');
  expect(await student.say(ASK)).toContain('Shall I go ahead?');
  expect(await prisma.callLeg.count({ where: { kind: 'LANDLORD' } })).toBe(0);

  expect(await student.say('Yes')).toContain('call you back');
  await until(() => student.inbox.some((message) => message.type === 'end'));
  student.socket.close();

  await until(
    async () =>
      (await prisma.callLeg.count({ where: { status: { in: ['COMPLETED', 'NO_ANSWER'] } } })) === 7,
  );
  const search = await prisma.searchRequest.findFirstOrThrow({
    include: { student: true, callLegs: { include: { landlord: true, offer: true } } },
  });
  expect(search).toMatchObject({
    area: 'Bosso',
    roomType: 'self-con',
    budgetMaxNgn: 250_000,
  });
  expect(search.student.consentAt).not.toBeNull();

  const legs = search.callLegs.filter((leg) => leg.kind === 'LANDLORD');
  expect(legs).toHaveLength(6);
  expect(legs.filter((leg) => leg.offer)).toHaveLength(5);
  expect(legs.filter((leg) => leg.status === 'NO_ANSWER')).toHaveLength(1);

  const starts = legs.map((leg) => leg.startedAt!.getTime()).sort((a, b) => a - b);
  expect(starts.at(-1)! - starts[0]).toBeGreaterThan(4_500);

  const intake = search.callLegs.find((leg) => leg.kind === 'STUDENT_INTAKE')!;
  const lines = await prisma.utterance.findMany({
    where: { callLegId: intake.id, speaker: 'STUDENT' },
    orderBy: { at: 'asc' },
  });
  expect(lines.map((line) => line.text)).toEqual(['Hello', ASK, 'Yes']);

  // With every call over, the student is rung back with the one room that fits.
  await until(() => rung.length === 1);
  expect(rung[0].to).toBe('+12025550123');
  expect(rung[0].twiml).toContain('Option 1: a self-con in Gidan Kwano, with Alhaji Musa');
  expect(rung[0].twiml).not.toContain('Option 2');

  const callback = await connect(rung[0].twiml, `CA-back-${rung[0].legId}`);
  expect(await callback.say('The first one, on Saturday')).toContain('Shall I go ahead?');
  expect(await prisma.inspection.count()).toBe(0);
  expect(await callback.say('Yes')).toContain('not booked until Alhaji Musa confirms');
  callback.socket.close();

  await until(async () => (await prisma.searchRequest.findFirstOrThrow()).status === 'DONE');
  expect(await prisma.inspection.findFirstOrThrow({ include: { offer: true } })).toMatchObject({
    status: 'REQUESTED',
    slotText: 'Saturday',
    searchRequestId: search.id,
    offer: { rank: 1, askingPriceNgn: 240_000 },
  });
});

/** Runs an intake call up to the student's yes. */
async function requestRoom(callSid: string) {
  const student = await call('+12025550123', callSid);
  await student.say(ASK);
  await student.say('Yes');
  student.socket.close();
}

it('rings back with what it has when a landlord’s call drags on', async () => {
  let release!: () => void;
  llm.stall = new Promise((resolve) => (release = resolve));
  try {
    await requestRoom('CA-slow');
    await until(() => rung.length === 1);
    expect(rung[0].twiml).toContain('Alhaji Musa');
    // She named a price, but until her call is over it is not an offer.
    expect(await prisma.offer.count({ where: { askingPriceNgn: 240_000 } })).toBe(2);
    expect(rung[0].twiml).not.toContain('Mrs Okafor');
    const stuck = { landlord: { personaKey: 'okafor' } };
    expect((await prisma.callLeg.findFirstOrThrow({ where: stuck })).status).toBe('IN_PROGRESS');
  } finally {
    release();
    llm.stall = undefined;
  }
  await until(async () => (await prisma.callLeg.count({ where: { status: 'IN_PROGRESS' } })) === 0);
  expect(rung).toHaveLength(1);
});

it('tries the student once more when they do not pick up', async () => {
  await requestRoom('CA-missed');
  await until(() => rung.length === 1);
  const report = async (legId: string) => {
    const path = `/twilio/status?leg=${legId}`;
    const response = await post(path, {
      CallSid: `CA-back-${legId}`,
      CallStatus: 'no-answer',
    });
    expect(response.status).toBe(204);
  };
  await report(rung[0].legId);
  await report(rung[0].legId); // Twilio can repeat itself.
  await until(() => rung.length === 2);
  await report(rung[1].legId);
  await until(async () => (await prisma.searchRequest.findFirstOrThrow()).status === 'FAILED');
  expect(rung).toHaveLength(2);
});

it('streams a swarm to the board as it happens, without phone numbers', async () => {
  let release!: () => void;
  llm.stall = new Promise((resolve) => (release = resolve));
  await requestRoom('CA-watched');
  const { id } = await prisma.searchRequest.findFirstOrThrow();
  const board = await watch(id);
  const okafor = () => board.states.at(-1)?.calls.find((c) => c.landlord === 'Mrs Okafor');
  // Her words and her price arrive while she is still on the line.
  await until(() => okafor()?.offer?.askingPriceNgn === 240_000);
  expect(okafor()).toMatchObject({ status: 'IN_PROGRESS', problem: null });
  expect(okafor()!.lines.at(-1)).toMatchObject({ speaker: 'landlord' });
  release();
  llm.stall = undefined;
  await until(() => board.states.at(-1)?.status === 'CALLING_BACK');
  board.stop();

  expect(board.states[0]).toMatchObject({
    ask: { area: 'Bosso', roomType: 'self-con', budgetMaxNgn: 250_000, moveInBy: '2099-03-31' },
  });
  expect(board.states.at(-1)!.calls.find((c) => c.landlord === 'Alhaji Musa')).toMatchObject({
    status: 'COMPLETED',
    offer: { askingPriceNgn: 240_000 },
    problem: null,
    rank: expect.any(Number) as number,
  });
  expect(JSON.stringify(board.states)).not.toContain('202555');

  const recent = (await (await fetch(`http://127.0.0.1:${port}/swarms`)).json()) as object[];
  expect(recent).toMatchObject([
    { id, ask: { area: 'Bosso' }, calls: 6, prices: [{ ngn: 240_000, fits: true }, {}] },
  ]);
});

it('keeps swarms that called real landlords off the public list', async () => {
  const student = await prisma.student.create({ data: { phone: '+12025550123' } });
  const landlord = await prisma.landlord.create({ data: { name: 'Real', phone: '+12025550177' } });
  await prisma.searchRequest.create({
    data: {
      studentId: student.id,
      dialedAt: new Date(),
      callLegs: { create: { kind: 'LANDLORD', landlordId: landlord.id } },
    },
  });
  expect(await (await fetch(`http://127.0.0.1:${port}/swarms`)).json()).toEqual([]);
});

it('has no board for a search that does not exist', async () => {
  expect((await fetch(`http://127.0.0.1:${port}/swarms/nope`)).status).toBe(404);
  expect((await fetch(`http://127.0.0.1:${port}/swarms/nope/events`)).status).toBe(404);
});

it('marks the search failed when the student hangs up early', async () => {
  const student = await call('+12025550123', 'CA2');
  await student.say('Hello');
  student.socket.close();
  await until(async () => (await prisma.searchRequest.findFirstOrThrow()).status === 'FAILED');
  expect(await prisma.callLeg.count({ where: { kind: 'LANDLORD' } })).toBe(0);
});

it('refuses requests Twilio did not sign', async () => {
  expect((await dialIn('+12025550123', 'CA3', 'wrong')).status).toBe(403);
  expect(await prisma.searchRequest.count()).toBe(0);

  const socket = new WebSocket(`ws://127.0.0.1:${port}/relay`);
  const [error] = (await once(socket, 'error')) as [Error];
  expect(error.message).toContain('403');
});

it('turns away hidden numbers and countries it cannot ring back', async () => {
  for (const from of ['anonymous', '+447400123456']) {
    const twiml = await (await dialIn(from, `CA-${from}`)).text();
    expect(twiml).toContain('<Hangup/>');
    expect(twiml).not.toContain('ConversationRelay');
  }
  expect(await prisma.student.count()).toBe(0);
});

it('answers a repeated webhook without starting a second search', async () => {
  await dialIn('+12025550123', 'CA5');
  await dialIn('+12025550123', 'CA5');
  expect(await prisma.searchRequest.count()).toBe(1);
});

it('allows 3 swarms a day per caller', async () => {
  const student = await prisma.student.create({ data: { phone: '+12025550123' } });
  const dialedAt = new Date();
  await prisma.searchRequest.createMany({
    data: [1, 2, 3].map(() => ({ studentId: student.id, dialedAt })),
  });
  expect(await (await dialIn('+12025550123', 'CA6')).text()).toContain('<Hangup/>');
  expect(await (await dialIn('+12025550124', 'CA7')).text()).toContain('ConversationRelay');
});

it('allows 20 swarms a day in all, counted again when the student says yes', async () => {
  const student = await call('+12025550123', 'CA8');
  await student.say(ASK);

  const other = await prisma.student.create({ data: { phone: '+12025550199' } });
  await prisma.searchRequest.createMany({
    data: Array.from({ length: 20 }, () => ({ studentId: other.id, dialedAt: new Date() })),
  });
  expect(await student.say('Yes')).toContain('busy');
  expect(await prisma.callLeg.count({ where: { kind: 'LANDLORD' } })).toBe(0);
  student.socket.close();
  await until(async () => (await prisma.callLeg.count({ where: { status: 'COMPLETED' } })) === 1);
});

const OURS = process.env.TWILIO_PHONE_NUMBER!;

it('holds a whole call over the phone, with the simulated landlord on his own number', async () => {
  const numbers = { musa: '+15005550001', adamu: '+15005550002' };
  await seedSimulatedLandlords(prisma, numbers);
  expect(await prisma.landlord.count()).toBe(6);
  await requestRoom('CA-by-phone');
  await until(() => landlordsRung.length === 2);
  const musa = landlordsRung.find((ring) => ring.to === numbers.musa)!;
  const adamu = landlordsRung.find((ring) => ring.to === numbers.adamu)!;
  expect(musa.detectVoicemail).toBe(false);

  // Twilio asks each number what to do with the call.
  const answer = async (To: string, From = OURS) =>
    (await post('/landlord-sim/voice', { From, To, CallSid: 'CA-in' })).text();
  expect(await answer(numbers.adamu)).toContain('<Reject reason="busy"/>');
  expect(await answer(numbers.musa, '+12025550123')).toContain('<Reject');
  await post(`/twilio/status?leg=${adamu.legId}`, { CallSid: 'CA', CallStatus: 'busy' });

  const caller = await connect(musa.twiml, `CA-out-${musa.legId}`);
  const landlord = await connect(await answer(numbers.musa), 'CA-in', '/landlord-sim/relay');
  const heard = await landlord.say(/welcomeGreeting="([^"]+)"/.exec(musa.twiml)![1]);
  expect(heard).toBe('It is free, 240 thousand. Come on Saturday. ');
  expect(await caller.say(heard)).toBe('Goodbye. ');
  await until(() => caller.inbox.some((message) => message.type === 'end'));
  caller.socket.close();
  landlord.socket.close();

  // Ranked once the phone calls and the text ones are all over.
  await until(() => rung.length === 1);
  expect(rung[0].twiml).toContain('Alhaji Musa');
  const leg = await prisma.callLeg.findUniqueOrThrow({
    where: { id: musa.legId },
    include: { offer: true, utterances: { orderBy: { at: 'asc' } } },
  });
  expect(leg).toMatchObject({
    status: 'COMPLETED',
    twilioCallSid: `CA-out-${musa.legId}`,
    offer: { askingPriceNgn: 240_000, vacant: true },
  });
  expect(leg.utterances.map((line) => line.speaker)).toEqual(['AGENT', 'LANDLORD', 'AGENT']);
  expect(leg.medianLatencyMs).not.toBeNull();
  const missed = await prisma.callLeg.findUniqueOrThrow({ where: { id: adamu.legId } });
  expect(missed.status).toBe('NO_ANSWER');
});

/** Rings a real landlord, without the queue, so the hour of the day does not matter. */
async function ringRealLandlord() {
  await prisma.searchRequest.create({
    data: {
      student: { create: { phone: '+12025550123' } },
      area: 'Bosso',
      roomType: 'self-con',
      budgetMaxNgn: 250_000,
      moveInBy: new Date('2099-03-31'),
      dialedAt: new Date(),
      status: 'NEGOTIATING',
      callLegs: {
        create: {
          kind: 'LANDLORD',
          status: 'RINGING',
          landlord: {
            create: {
              name: 'Real',
              phone: '+15005550009',
              aiCallConsentAt: new Date(),
              listings: {
                create: [
                  { area: 'Tunga', roomType: 'single room' },
                  { area: 'Bosso', roomType: 'self-con' },
                ],
              },
            },
          },
        },
      },
    },
  });
  const leg = await prisma.callLeg.findFirstOrThrow({
    include: { searchRequest: true, landlord: { include: { listings: true } } },
  });
  await app.get(Dialer).dial(leg);
  const ring = landlordsRung[0];
  return {
    ring,
    pickUp: () => connect(ring.twiml, `CA-out-${ring.legId}`),
    leg: () =>
      prisma.callLeg.findFirstOrThrow({
        where: { id: leg.id },
        include: {
          landlord: true,
          offer: { include: { listing: true } },
          utterances: { orderBy: { at: 'asc' } },
        },
      }),
  };
}

it('tells a real landlord it is an AI, asks about the matching room, and keeps what they heard', async () => {
  const { ring, pickUp, leg } = await ringRealLandlord();
  expect(ring).toMatchObject({ to: '+15005550009', detectVoicemail: true });
  expect(ring.twiml).toContain('AI assistant calling for a student about your room in Bosso');
  expect(ring.twiml).toContain('welcomeGreetingInterruptible="none"');

  const landlord = await pickUp();
  await landlord.say('It is free, 240 thousand.');
  landlord.send({ type: 'interrupt', utteranceUntilInterrupt: 'Good' });
  await until(async () => (await leg()).utterances.at(-1)!.interrupted);
  landlord.socket.close();
  await until(async () => (await leg()).status === 'COMPLETED');
  expect(await leg()).toMatchObject({
    offer: { askingPriceNgn: 240_000, listing: { area: 'Bosso' } },
    landlord: { optedOutAt: null },
  });
  expect((await leg()).utterances.at(-1)!.text).toBe('Good');
  await until(() => rung.length === 1);
});

it('never rings a landlord again who asks for that', async () => {
  const { pickUp, leg } = await ringRealLandlord();
  const landlord = await pickUp();
  expect(await landlord.say('Stop calling me.')).toContain('will not call you again');
  await until(() => landlord.inbox.some((message) => message.type === 'end'));
  landlord.socket.close();
  await until(async () => (await leg()).status === 'COMPLETED');
  expect((await leg()).landlord!.optedOutAt).not.toBeNull();
});

it('hangs up on voicemail, and keeps nothing it said', async () => {
  const { ring, pickUp, leg } = await ringRealLandlord();
  const machine = await pickUp();
  const path = `/twilio/answered-by?leg=${ring.legId}`;
  const callSid = `CA-out-${ring.legId}`;
  expect((await post(path, { CallSid: callSid, AnsweredBy: 'human' }, 'wrong')).status).toBe(403);
  await post(path, { CallSid: callSid, AnsweredBy: 'human' });
  await machine.say('It is free, 240 thousand.');
  expect((await leg()).status).toBe('IN_PROGRESS');

  await post(path, { CallSid: callSid, AnsweredBy: 'machine_start' });
  expect(hungUp).toEqual([callSid]);
  machine.socket.close();
  await until(() => rung.length === 1);
  expect((await leg()).status).toBe('VOICEMAIL');
  expect(rung[0].twiml).not.toContain('Option 1');
});

it('marks a landlord call failed if it was answered but never reached us', async () => {
  const { ring, leg } = await ringRealLandlord();
  await post(`/twilio/status?leg=${ring.legId}`, { CallSid: 'CA', CallStatus: 'completed' });
  expect((await leg()).status).toBe('FAILED');
  await until(() => rung.length === 1);
});

// Last, because it stops the app.
it('saves calls that end as it shuts down', async () => {
  const cutOff = await call('+12025550123', 'CA9');
  const hangingUp = await call('+12025550124', 'CA10');
  await cutOff.say('Hello');
  await hangingUp.say('Hello');
  hangingUp.socket.close();
  // A board left open must not hold the shutdown up.
  await watch((await prisma.searchRequest.findFirstOrThrow()).id);
  await app.close();

  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  expect(await db.utterance.count({ where: { speaker: 'STUDENT' } })).toBe(2);
  expect(await db.searchRequest.count({ where: { status: 'FAILED' } })).toBe(2);
  await db.$disconnect();
});
