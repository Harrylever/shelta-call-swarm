/** The calendar date in Lagos, as YYYY-MM-DD. */
export const lagosDate = (at: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(at);
