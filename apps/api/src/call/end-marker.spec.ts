import { splitEndMarker } from './end-marker';

async function run(...pieces: string[]) {
  const spoken: string[] = [];
  const reply = splitEndMarker(
    (async function* () {
      yield* pieces;
    })(),
  );
  let step = await reply.next();
  while (!step.done) {
    spoken.push(step.value);
    step = await reply.next();
  }
  return { spoken: spoken.join(''), pieces: spoken, ended: step.value };
}

describe('splitEndMarker', () => {
  it('passes speech through as it comes', async () => {
    expect(await run('Hello ', 'there')).toEqual({
      spoken: 'Hello there',
      pieces: ['Hello ', 'there'],
      ended: false,
    });
  });
  it('never speaks the marker, even split over pieces', async () => {
    expect(await run('Goodbye. <', 'EN', 'D>')).toMatchObject({ spoken: 'Goodbye. ', ended: true });
  });
  it('gives back a "<" that was not the marker', async () => {
    expect(await run('a <', 'b')).toMatchObject({ spoken: 'a <b', ended: false });
  });
});
