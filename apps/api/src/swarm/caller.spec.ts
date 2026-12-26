import { canCallBack } from './caller';

describe('canCallBack', () => {
  it.each([
    ['a US number', '+12025550123', true],
    ['a Canadian number', '+14165550123', true],
    ['a Nigerian mobile', '+2348031234567', true],
    ['a UK number', '+447400123456', false],
    ['a Jamaican number, which also starts with +1', '+18765550123', false],
    ['a US premium-rate number', '+19005550123', false],
    ['a hidden number', 'anonymous', false],
    ['nothing', undefined, false],
  ])('%s', (_name, from, expected) => {
    expect(canCallBack(from)).toBe(expected);
  });
});
