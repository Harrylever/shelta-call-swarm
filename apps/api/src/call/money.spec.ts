import { extractNairaAmounts } from './money';

describe('extractNairaAmounts', () => {
  it.each([
    ['₦280k for the year', [280_000]],
    ['It is 250,000 naira', [250_000]],
    ['250 thousand, last price', [250_000]],
    ['two hundred and fifty thousand', [250_000]],
    ['Two hundred and eighty thousand, or two-fifty if you pay the year', [280_000, 250_000]],
    ['one point two million', [1_200_000]],
    ['1.2 million', [1_200_000]],
    ['one hundred and twenty-five thousand five hundred', [125_500]],
  ])('reads %s', (text, expected) => {
    expect(extractNairaAmounts(text)).toEqual(expected);
  });

  it('reads a bare number under a thousand as thousands, as rent is spoken', () => {
    expect(extractNairaAmounts('Bring 250 and it is yours')).toEqual([250_000]);
  });

  it('finds nothing where no number is said', () => {
    expect(extractNairaAmounts('Let me check with oga and call back')).toEqual([]);
  });
});
