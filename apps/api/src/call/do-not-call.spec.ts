import { asksNotToBeCalled } from './do-not-call';

it.each([
  'Please stop calling me.',
  'Don’t call me again.',
  'Do not ever ring this number again!',
  'Never call here again',
  'Remove my number.',
  'Abeg, take my number off your list.',
])('hears “%s” as an opt-out', (said) => expect(asksNotToBeCalled(said)).toBe(true));

it.each([
  'Don’t call me now, I am driving. Call tomorrow.',
  'I am not interested.',
  'You can call me again on Saturday.',
  'Do not call it expensive, it is a fine room.',
  'No, 280 is my last price.',
])('does not hear “%s” as one', (said) => expect(asksNotToBeCalled(said)).toBe(false));
