import assert from 'node:assert/strict';
import { test } from 'node:test';
import { laneReach, lanePosition } from './lane.ts';
import { askInWords, clock, tally } from './words.ts';

test('the budget is always in the middle, cheaper to its left', () => {
  const reach = laneReach(250_000, [220_000, 350_000]);
  assert.equal(lanePosition(250_000, 250_000, reach), 50);
  assert.ok(lanePosition(220_000, 250_000, reach) < 50);
  assert.ok(lanePosition(350_000, 250_000, reach) > 50);
});

test('the dearest and the cheapest price stay inside the lane', () => {
  const prices = [20_000, 900_000];
  const reach = laneReach(250_000, prices);
  for (const price of prices) {
    const position = lanePosition(price, 250_000, reach);
    assert.ok(position >= 0 && position <= 100);
  }
});

test('prices close to the budget do not stretch the lane', () => {
  assert.equal(laneReach(250_000, [249_000]), laneReach(250_000, []));
});

test('the ask in words', () => {
  const ask = { area: 'Bosso', roomType: 'self-con', budgetMaxNgn: 270_000, moveInBy: '2027-01-31' };
  assert.equal(askInWords(ask), 'Self-con in Bosso, up to ₦270,000 a year');
  assert.equal(
    askInWords({ ...ask, area: 'any', roomType: 'any' }),
    'Any room in Minna, up to ₦270,000 a year',
  );
});

test('the clock', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(61_900), '1:01');
  assert.equal(clock(-500), '0:00');
});

test('calls are counted by what they are doing', () => {
  const calls = (['QUEUED', 'RINGING', 'IN_PROGRESS', 'COMPLETED', 'NO_ANSWER', 'FAILED'] as const).map(
    (status) => ({ status }),
  );
  assert.deepEqual(tally(calls), { dialling: 2, talking: 1, done: 3 });
});
