import { factsSchema } from './offer';
import { END_MARKER, runTextCall, type Speaker } from './text-call';

const says = (...lines: string[]): Speaker => {
  const queue = [...lines];
  return async function* () {
    const line = queue.shift();
    if (line === undefined) throw new Error('script ran out');
    // In pieces, as a model streams it.
    for (let i = 0; i < line.length; i += 4) yield line.slice(i, i + 4);
  };
};
const noFacts = () => Promise.resolve(factsSchema.parse({}));

describe('runTextCall', () => {
  it('alternates turns from the opening until the caller ends the call', async () => {
    const result = await runTextCall({
      opening: 'Hello',
      landlord: says('Who is this?', 'Okay, bye.'),
      caller: says(`Shelta. Goodbye. ${END_MARKER}`),
      extract: noFacts,
      maxTurns: 20,
    });
    expect(result.turns.map((t) => [t.speaker, t.text])).toEqual([
      ['caller', 'Hello'],
      ['landlord', 'Who is this?'],
      ['caller', 'Shelta. Goodbye.'],
    ]);
    expect(result.endedBy).toBe('caller');
  });

  it('reports each turn and each change to the offer as it happens', async () => {
    const heard: string[] = [];
    const result = await runTextCall({
      opening: 'Hello',
      landlord: says('It is free.'),
      caller: says(`Goodbye. ${END_MARKER}`),
      extract: () => Promise.resolve(factsSchema.parse({ vacant: true })),
      maxTurns: 20,
      onTurn: (turn) => heard.push(turn.text),
      onOffer: (offer) => heard.push(`vacant: ${offer.vacant}`),
    });
    expect(heard.filter((line) => !line.startsWith('vacant'))).toEqual(
      result.turns.map((turn) => turn.text),
    );
    expect(heard).toContain('vacant: true');
  });

  it('lets the landlord hang up', async () => {
    const result = await runTextCall({
      opening: 'Hello',
      landlord: says(`Not interested. ${END_MARKER}`),
      caller: says(),
      extract: noFacts,
      maxTurns: 20,
    });
    expect(result.endedBy).toBe('landlord');
    expect(result.turns).toHaveLength(2);
  });

  it('stops at the turn limit', async () => {
    const result = await runTextCall({
      opening: 'Hello',
      landlord: says('a', 'b', 'c'),
      caller: says('d', 'e', 'f'),
      extract: noFacts,
      maxTurns: 4,
    });
    expect(result.endedBy).toBe('turn_limit');
    expect(result.turns).toHaveLength(4);
  });

  it('builds the offer from every landlord turn, the last one included', async () => {
    const result = await runTextCall({
      opening: 'Is it free?',
      landlord: says('Yes, 280k.', `Okay, 250k then. ${END_MARKER}`),
      caller: says('Can you do less?'),
      extract: ({ landlord }) =>
        Promise.resolve(
          factsSchema.parse(
            landlord.startsWith('Yes')
              ? { vacant: true, askingPriceNgn: 280_000 }
              : { finalPriceNgn: 250_000 },
          ),
        ),
      maxTurns: 20,
    });
    expect(result.offer).toMatchObject({
      vacant: true,
      askingPriceNgn: 280_000,
      finalPriceNgn: 250_000,
    });
  });

  it('answers without waiting for extraction', async () => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const result = await runTextCall({
      opening: 'Hello',
      landlord: says('280k'),
      caller: async function* () {
        release(); // Only reached if the reply does not wait for extraction.
        yield `Thanks ${END_MARKER}`;
      },
      extract: () => slow.then(() => factsSchema.parse({ askingPriceNgn: 280_000 })),
      maxTurns: 20,
    });
    expect(result.offer.askingPriceNgn).toBe(280_000);
  });

  it('carries on when extraction fails, and reports it', async () => {
    const result = await runTextCall({
      opening: 'Hello',
      landlord: says('280k'),
      caller: says(`Bye ${END_MARKER}`),
      extract: () => Promise.reject(new Error('bad JSON')),
      maxTurns: 20,
    });
    expect(result.endedBy).toBe('caller');
    expect(result.extractionErrors).toEqual(['bad JSON']);
  });

  it('fails the call when a speaker says nothing', async () => {
    await expect(
      runTextCall({
        opening: 'Hello',
        landlord: says(''),
        caller: says(),
        extract: noFacts,
        maxTurns: 20,
      }),
    ).rejects.toThrow('landlord gave an empty reply');
  });
});
