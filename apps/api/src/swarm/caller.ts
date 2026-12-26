import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

/** Where the student can be rung back. Keep Twilio's Voice geographic permissions the same. */
const CALLBACK_COUNTRIES = ['US', 'CA', 'NG'];

/**
 * Whether we would ring this caller back. Anyone can call the line, so this
 * keeps a caller from running up calls to costly numbers.
 */
export function canCallBack(from: string | undefined): from is string {
  const number = from ? parsePhoneNumberFromString(from) : undefined;
  return (
    number !== undefined &&
    number.isValid() &&
    CALLBACK_COUNTRIES.includes(number.country ?? '') &&
    number.getType() !== 'PREMIUM_RATE'
  );
}
