import { twiml } from 'twilio';
import type { Persona } from '../personas/personas';

/** Local words that speech-to-text would otherwise miss. */
const HINTS =
  'FUTMinna, Minna, Gidan Kwano, Bosso, Tunga, Chanchaga, self-con, self-contained, room and parlour, naira, caretaker';

/** Hands a call to the relay socket, for the leg it belongs to. */
export function conversationTwiml(
  relayUrl: string,
  legId: string,
  opening: string,
  { interruptible = true } = {},
): string {
  const response = new twiml.VoiceResponse();
  response
    .connect()
    .conversationRelay({
      url: relayUrl,
      welcomeGreeting: opening,
      ...(!interruptible && { welcomeGreetingInterruptible: 'none' }),
      hints: HINTS,
    })
    .parameter({ name: 'legId', value: legId });
  return response.toString();
}

/** A simulated landlord picks up and waits to be spoken to. */
export function simulatedLandlordTwiml(relayUrl: string, { key, voice }: Persona): string {
  const response = new twiml.VoiceResponse();
  response
    .connect()
    .conversationRelay({ url: relayUrl, ttsProvider: 'ElevenLabs', voice, hints: HINTS })
    .parameter({ name: 'persona', value: key });
  return response.toString();
}

/** The caller hears a busy line, and nobody picks up. */
export function rejectTwiml(): string {
  const response = new twiml.VoiceResponse();
  response.reject({ reason: 'busy' });
  return response.toString();
}

export function sayAndHangUpTwiml(text: string): string {
  const response = new twiml.VoiceResponse();
  response.say(text);
  response.hangup();
  return response.toString();
}
