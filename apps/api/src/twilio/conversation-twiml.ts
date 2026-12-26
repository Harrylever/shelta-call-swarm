import { twiml } from 'twilio';

/** Local words that speech-to-text would otherwise miss. */
const HINTS =
  'FUTMinna, Minna, Gidan Kwano, Bosso, Tunga, Chanchaga, self-con, self-contained, room and parlour, naira, caretaker';

/** Hands a call to the relay socket, for the leg it belongs to. */
export function conversationTwiml(relayUrl: string, legId: string, opening: string): string {
  const response = new twiml.VoiceResponse();
  response
    .connect()
    .conversationRelay({ url: relayUrl, welcomeGreeting: opening, hints: HINTS })
    .parameter({ name: 'legId', value: legId });
  return response.toString();
}

export function sayAndHangUpTwiml(text: string): string {
  const response = new twiml.VoiceResponse();
  response.say(text);
  response.hangup();
  return response.toString();
}
