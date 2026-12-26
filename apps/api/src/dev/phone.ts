import 'dotenv/config';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline/promises';
import { text } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { getExpectedTwilioSignature } from 'twilio/lib/webhooks/webhooks';
import { WebSocket } from 'ws';
import { LOCAL_PHONE_URL } from '../twilio/student-phone';

/**
 * Calls the student line without a phone, then waits to be called back. It
 * does what Twilio does, signed webhooks and a signed socket, with typed lines
 * in place of speech.
 */
const { values, positionals } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: {
    from: { type: 'string', default: '+12025550123' },
    /** A line to say on the callback. Can be repeated. */
    then: { type: 'string', multiple: true, default: [] },
  },
});
// Lines given as arguments are said in turn. Otherwise they are typed.
const scripted = positionals.length > 0;

const { PUBLIC_URL, TWILIO_AUTH_TOKEN: token, PORT = '4000' } = process.env;
const local = `127.0.0.1:${PORT}`;

interface Ring {
  twiml: string;
  callSid: string;
  legId: string;
}

async function main() {
  if (!PUBLIC_URL || !token) {
    throw new Error('Set PUBLIC_URL and TWILIO_AUTH_TOKEN in apps/api/.env.');
  }
  const rings = createServer();
  rings.listen(Number(new URL(LOCAL_PHONE_URL).port), '127.0.0.1');
  await once(rings, 'listening');
  const ring = new Promise<Ring>((resolve) => {
    rings.on('request', (request, response) => {
      void text(request).then((body) => {
        response.end();
        resolve(JSON.parse(body) as Ring);
      });
    });
  });

  const callSid = `CAphone${Date.now()}`;
  const { status, body } = await post('/twilio/voice', { From: values.from, CallSid: callSid });
  if (status !== 200) throw new Error(`The API answered with status ${status}`);
  const endedByShelta = await hold(body, callSid, [...positionals]);

  if (endedByShelta && (!scripted || values.then.length > 0)) {
    console.log('Waiting for the callback. Press Ctrl+C to stop.');
    const callback = await ring;
    console.log('-- your phone rings --');
    await hold(callback.twiml, callback.callSid, [...values.then]);
    await post(`/twilio/status?leg=${callback.legId}`, {
      CallSid: callback.callSid,
      CallStatus: 'completed',
    });
  }
  rings.close();
}

async function post(path: string, params: Record<string, string>) {
  const response = await fetch(`http://${local}${path}`, {
    method: 'POST',
    headers: { 'x-twilio-signature': sign(new URL(PUBLIC_URL!).origin + path, params) },
    body: new URLSearchParams(params),
  });
  return { status: response.status, body: await response.text() };
}

const sign = (url: string, params = {}) => getExpectedTwilioSignature(token!, url, params);

/** Follows the TwiML to the end of the call. True if Shelta ended a conversation. */
async function hold(twiml: string, callSid: string, lines: string[]): Promise<boolean> {
  const attribute = (pattern: RegExp) => pattern.exec(twiml)?.[1];
  const url = attribute(/ url="([^"]+)"/);
  if (!url) {
    console.log(`Shelta: ${attribute(/<Say>([^<]+)/) ?? twiml}`);
    return false;
  }

  console.log(`Shelta: ${attribute(/welcomeGreeting="([^"]+)"/)}`);
  const socket = new WebSocket(`ws://${local}/relay`, {
    headers: { 'x-twilio-signature': sign(url) },
  });
  const send = (message: object) => socket.send(JSON.stringify(message));
  const terminal = scripted
    ? undefined
    : createInterface({ input: process.stdin, output: process.stdout });
  let ended = false;
  let askedAt = 0;
  let atStart = true;
  let silence: NodeJS.Timeout | undefined;

  const speak = async () => {
    const line = terminal ? await terminal.question('You: ') : lines.shift();
    if (line === undefined || ended) return;
    if (!terminal) console.log(`You: ${line}`);
    askedAt = performance.now();
    send({ type: 'prompt', voicePrompt: line, lang: 'en-US', last: true });
  };

  socket.on('open', () => {
    const legId = attribute(/name="legId" value="([^"]+)"/);
    send({ type: 'setup', callSid, customParameters: { legId } });
    void speak();
  });
  socket.on('message', (data: Buffer) => {
    const message = JSON.parse(data.toString()) as { type: string; token?: string; last?: boolean };
    if (message.type === 'end') {
      ended = true;
      socket.close();
      return;
    }
    if (atStart) process.stdout.write(`Shelta (${Math.round(performance.now() - askedAt)} ms): `);
    atStart = message.last === true;
    process.stdout.write(message.token ?? '');
    if (!message.last) return;
    process.stdout.write('\n');
    // With the script used up, stay on the line for the hang-up, then give up.
    if (scripted && lines.length === 0) silence = setTimeout(() => socket.close(), 20_000);
    else void speak();
  });
  socket.on('error', (error) => console.error(error.message));
  await new Promise((resolve) => socket.on('close', resolve));
  clearTimeout(silence);
  terminal?.close();
  console.log('-- call ended --');
  return ended;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
