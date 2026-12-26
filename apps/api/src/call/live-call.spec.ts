import { LiveCall, type LiveCallOptions } from './live-call';
import { factsSchema } from './offer';
import { END_MARKER, type Speaker } from './text-call';

const says = (...lines: string[]): Speaker => {
  const queue = [...lines];
  return async function* () {
    const line = queue.shift();
    if (line === undefined) throw new Error('script ran out');
    for (let i = 0; i < line.length; i += 4) yield line.slice(i, i + 4);
  };
};

function start(options: Partial<LiveCallOptions>) {
  const spoken: string[] = [];
  const log: string[] = [];
  const call = new LiveCall({
    self: 'caller',
    opening: 'Hello',
    reply: says(),
    extract: () => Promise.resolve(factsSchema.parse({})),
    say: (text, last) => spoken.push(last ? `${text}|` : text),
    onTurn: (turn) => log.push(`${turn.speaker}: ${turn.text}${turn.interrupted ? ' [cut]' : ''}`),
    onTurnCut: (turn) => log.push(`cut to: ${turn.text}`),
    onOffer: (offer) => log.push(`asking ${offer.askingPriceNgn}`),
    onDoNotCall: () => log.push('do not call'),
    onError: (error) => log.push(String(error)),
    ...options,
  });
  return { call, log, spoken: () => spoken.join('') };
}

describe('LiveCall', () => {
  it('speaks each reply as it comes and ends at the goodbye, without the marker', async () => {
    const { call, log, spoken } = start({
      reply: says('Is it free?', `Goodbye. ${END_MARKER}`),
      extract: undefined,
    });
    expect(await call.hear('Hello?')).toBeNull();
    expect(await call.hear('No.')).toBe('ended');
    expect(await call.hear('Bye')).toBeNull();
    expect(spoken()).toBe('Is it free?|Goodbye. |');
    expect(log).toEqual([
      'caller: Hello',
      'landlord: Hello?',
      'caller: Is it free?',
      'landlord: No.',
      'caller: Goodbye.',
    ]);
  });

  it('answers without waiting for the facts, and has them all once settled', async () => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const { call, log } = start({
      reply: says('Thanks.'),
      extract: () => slow.then(() => factsSchema.parse({ askingPriceNgn: 280_000 })),
    });
    await call.hear('It is 280 thousand.');
    expect(log.at(-1)).toBe('caller: Thanks.');
    release();
    await call.settled();
    expect(log.at(-1)).toBe('asking 280000');
  });

  it('keeps only what was heard of a reply that had been written in full', async () => {
    const { call, log } = start({ reply: says('Can you take 250 thousand?', 'Okay.') });
    await call.hear('280.');
    call.interrupt('Can you take');
    expect(log.at(-1)).toBe('cut to: Can you take');
    await call.hear('No.');
    expect(call.turns.map((turn) => turn.text)).toEqual(['Hello', '280.', 'Can you take', 'No.', 'Okay.']);
  });

  it('stops a reply still being written when it is interrupted', async () => {
    let aborted = false;
    let begun!: () => void;
    const started = new Promise<void>((resolve) => (begun = resolve));
    const { call, log, spoken } = start({
      reply: async function* (_turns, _offer, signal) {
        yield 'Can you ';
        begun();
        await new Promise<void>((resolve) => signal!.addEventListener('abort', () => resolve()));
        aborted = true;
        yield 'take less?';
      },
    });
    const answering = call.hear('280.');
    await started;
    call.interrupt('Can');
    expect(await answering).toBeNull();
    expect(aborted).toBe(true);
    expect(spoken()).toBe('Can you ');
    expect(log.at(-1)).toBe('caller: Can [cut]');
  });

  it('checks a price against what the landlord heard before answering', async () => {
    const { call } = start({
      reply: says('So 250 thousand?', 'Okay.'),
      extract: ({ caller }) =>
        Promise.resolve(factsSchema.parse(caller.includes('250') ? { finalPriceNgn: 250_000 } : {})),
    });
    await call.hear('280 thousand.');
    await call.hear('Yes.');
    await call.settled();
    expect(call.offer.finalPriceNgn).toBe(250_000);
  });

  it('apologises and hangs up at once when told not to call again', async () => {
    const { call, log, spoken } = start({ reply: says('How much is it?') });
    expect(await call.hear('Please stop calling me.')).toBe('ended');
    expect(log).toContain('do not call');
    expect(spoken()).toMatch(/sorry.*Goodbye\.\|$/i);
  });

  it('hears it from the model too, when the words are unusual', async () => {
    const { call, log } = start({
      reply: says(`Sorry. Goodbye. ${END_MARKER}`),
      extract: () => Promise.resolve(factsSchema.parse({ doNotCall: true })),
    });
    await call.hear('Forget this number.');
    await call.settled();
    expect(log.filter((line) => line === 'do not call')).toHaveLength(1);
  });

  it('asks again after one failed reply, and gives up after two', async () => {
    const { call, spoken } = start({ reply: says() });
    expect(await call.hear('Hello?')).toBeNull();
    expect(spoken()).toContain('say that again?|');
    expect(await call.hear('Hello?')).toBe('failed');
    expect(spoken()).toContain('Goodbye.|');
  });

  it('ends a call that gets nowhere', async () => {
    const { call } = start({ reply: says(...Array.from({ length: 40 }, () => 'And?')) });
    let heard = 0;
    while ((await call.hear('Hm.')) === null && heard < 40) heard++;
    expect(heard).toBeLessThan(20);
  });

  it('plays the landlord too, with nothing said first', async () => {
    const { call } = start({
      self: 'landlord',
      opening: undefined,
      reply: says('Yes?'),
      // Nobody follows this side, but it still has to remember the call.
      onTurn: undefined,
    });
    await call.hear('Is this a good time?');
    expect(call.turns.map((turn) => turn.speaker)).toEqual(['caller', 'landlord']);
  });
});
