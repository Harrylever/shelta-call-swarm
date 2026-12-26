import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { getExpectedTwilioSignature } from 'twilio/lib/webhooks/webhooks';
import { WebSocket } from 'ws';

/**
 * Calls the student line without a phone. It does what Twilio does, a signed
 * webhook and then a signed socket, with typed lines in place of speech.
 */
const { values, positionals } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: { from: { type: 'string', default: '+12025550123' } },
});

const { PUBLIC_URL, TWILIO_AUTH_TOKEN: token, PORT = '4000' } = process.env;
const local = `127.0.0.1:${PORT}`;

async function main() {
  if (!PUBLIC_URL || !token) throw new Error('Set PUBLIC_URL and TWILIO_AUTH_TOKEN in apps/api/.env.');
  const sign = (url: string, params = {}) => getExpectedTwilioSignature(token, url, params);

  const callSid = `CAphone${Date.now()}`;
  const params = { From: values.from, CallSid: callSid };
  const webhook = `${new URL(PUBLIC_URL).origin}/twilio/voice`;
  const response = await fetch(`http://${local}/twilio/voice`, {
    method: 'POST',
    headers: { 'x-twilio-signature': sign(webhook, params) },
    body: new URLSearchParams(params),
  });
  const twiml = await response.text();
  const attribute = (pattern: RegExp) => pattern.exec(twiml)?.[1];
  const url = attribute(/ url="([^"]+)"/);
  if (!response.ok || !url) {
    console.log(attribute(/<Say>([^<]+)/) ?? `${response.status} ${twiml}`);
    return;
  }

  console.log(`Shelta: ${attribute(/welcomeGreeting="([^"]+)"/)}`);
  const socket = new WebSocket(`ws://${local}/relay`, {
    headers: { 'x-twilio-signature': sign(url) },
  });
  const send = (message: object) => socket.send(JSON.stringify(message));

  // Lines given as arguments are said in turn. Otherwise they are typed.
  const script = [...positionals];
  const terminal = positionals.length
    ? undefined
    : createInterface({ input: process.stdin, output: process.stdout });
  let ended = false;
  let askedAt = 0;
  let atStart = true;

  const speak = async () => {
    const line = terminal ? await terminal.question('You: ') : script.shift();
    if (line === undefined || ended) return;
    if (!terminal) console.log(`You: ${line}`);
    askedAt = performance.now();
    send({ type: 'prompt', voicePrompt: line, lang: 'en-US', last: true });
  };

  socket.on('open', () => {
    send({ type: 'setup', callSid, customParameters: { legId: attribute(/name="legId" value="([^"]+)"/) } });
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
    if (!terminal && script.length === 0) setTimeout(() => socket.close(), 20_000).unref();
    else void speak();
  });
  socket.on('error', (error) => console.error(error.message));
  socket.on('close', () => {
    terminal?.close();
    console.log('-- call ended --');
    process.exit(0);
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
