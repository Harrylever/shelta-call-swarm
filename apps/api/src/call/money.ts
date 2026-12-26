const UNITS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen',
  'nineteen',
];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES: Record<string, number> = {
  k: 1_000,
  thousand: 1_000,
  m: 1_000_000,
  million: 1_000_000,
};
/** Below this a bare number is a count, a time or a date, not a rent in thousands. */
const SMALLEST_BARE_RENT = 20;

/**
 * Every amount said in a line of speech, in the order said. Rent is spoken in
 * thousands, so a bare "250" or "two-fifty" is 250,000.
 */
export function extractNairaAmounts(text: string): number[] {
  const tokens = text.toLowerCase().match(/\d[\d,]*(?:\.\d+)?|[a-z]+/g) ?? [];
  const amounts: number[] = [];
  let total = 0;
  let group = 0;
  let scaled = false;
  let saidHundred = false;

  const flush = () => {
    const value = total + group;
    if (scaled || value >= 1_000) amounts.push(Math.round(value));
    else if (value >= SMALLEST_BARE_RENT) amounts.push(Math.round(value * 1_000));
    total = 0;
    group = 0;
    scaled = false;
    saidHundred = false;
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const unit = UNITS.indexOf(token);
    const ten = TENS.indexOf(token);

    if (/^\d/.test(token)) {
      if (group > 0) flush();
      group = Number(token.replaceAll(',', ''));
    } else if (unit >= 0) {
      const continues = group === 0 || saidHundred || (group % 10 === 0 && unit < 10);
      if (!continues) flush();
      group += unit;
    } else if (ten >= 0) {
      const value = (ten + 2) * 10;
      // "two fifty" is 250.
      if (group > 0 && group < 10 && !saidHundred) group = group * 100 + value;
      else {
        if (group > 0 && !saidHundred) flush();
        group += value;
      }
    } else if (token === 'hundred' && group > 0) {
      group *= 100;
      saidHundred = true;
    } else if (token === 'point' && group > 0) {
      let place = 0.1;
      for (let digit = UNITS.indexOf(tokens[i + 1]); digit >= 0 && digit < 10; ) {
        group += digit * place;
        place /= 10;
        i++;
        digit = UNITS.indexOf(tokens[i + 1]);
      }
    } else if (token in SCALES && group > 0) {
      total += group * SCALES[token];
      group = 0;
      scaled = true;
      saidHundred = false;
    } else if (token !== 'and') {
      flush();
    }
  }
  flush();
  return amounts;
}

export const formatNaira = (amount: number) => `₦${amount.toLocaleString('en-NG')}`;
