/** "31 January", from YYYY-MM-DD. */
export const spokenDate = (date: string): string =>
  new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
