/** How a call that nobody answered is kept, from Twilio's word for it. Null for any other. */
export function missedStatus(twilioStatus: string): 'NO_ANSWER' | 'FAILED' | null {
  if (twilioStatus === 'failed') return 'FAILED';
  return ['no-answer', 'busy', 'canceled'].includes(twilioStatus) ? 'NO_ANSWER' : null;
}
