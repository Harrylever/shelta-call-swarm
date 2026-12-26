import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FireworksClient } from './fireworks';

let server: Server;
const serve = async (listener: RequestListener) => {
  server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return new FireworksClient({ apiKey: 'k', model: 'm', baseUrl: `http://127.0.0.1:${port}` });
};
const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
const messages = [{ role: 'user' as const, content: 'hi' }];

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

describe('FireworksClient', () => {
  it('streams tokens, even when an event or a character is split between packets', async () => {
    const body = Buffer.from(`${chunk('₦250k')}${chunk(' okay')}data: [DONE]\n\n`);
    const cut = body.indexOf(Buffer.from('₦')) + 1;
    const client = await serve((_req, res) => {
      res.write(body.subarray(0, cut));
      setTimeout(() => res.end(body.subarray(cut)), 20);
    });
    const pieces: string[] = [];
    for await (const piece of client.stream({ messages })) pieces.push(piece);
    expect(pieces).toEqual(['₦250k', ' okay']);
  });

  it('fails when the stream ends before the model is done', async () => {
    const client = await serve((_req, res) => res.end(chunk('half a sen')));
    const read = async () => {
      for await (const piece of client.stream({ messages })) void piece;
    };
    await expect(read()).rejects.toThrow('cut off');
  });

  it('reports a refusal by its status, without the body', async () => {
    const client = await serve((_req, res) => {
      res.statusCode = 401;
      res.end('secret detail');
    });
    await expect(client.json({ messages })).rejects.toThrow(/^Fireworks answered with status 401$/);
  });

  it('asks for and parses JSON', async () => {
    let sent = '';
    const client = await serve((req, res) => {
      req.on('data', (d) => (sent += d));
      req.on('end', () => res.end(JSON.stringify({ choices: [{ message: { content: '{"a":1}' } }] })));
    });
    await expect(client.json({ messages, temperature: 0 })).resolves.toEqual({ a: 1 });
    expect(JSON.parse(sent)).toMatchObject({
      model: 'm',
      temperature: 0,
      response_format: { type: 'json_object' },
    });
  });

  it('turns thinking off, which would delay the first spoken word', async () => {
    let sent = '';
    const client = await serve((req, res) => {
      req.on('data', (d) => (sent += d));
      req.on('end', () => res.end(`${chunk('ok')}data: [DONE]\n\n`));
    });
    for await (const piece of client.stream({ messages })) void piece;
    expect(JSON.parse(sent)).toMatchObject({ reasoning_effort: 'none' });
  });

  it('leaves thinking to the model when asked to, with room to do it', async () => {
    let sent = '';
    await serve((req, res) => {
      req.on('data', (d) => (sent += d));
      req.on('end', () => res.end(JSON.stringify({ choices: [{ message: { content: '{}' } }] })));
    });
    const { port } = server.address() as AddressInfo;
    const client = new FireworksClient({
      apiKey: 'k',
      model: 'm',
      baseUrl: `http://127.0.0.1:${port}`,
      thinking: true,
    });
    await client.json({ messages });
    expect(JSON.parse(sent)).not.toHaveProperty('reasoning_effort');
    expect((JSON.parse(sent) as { max_tokens: number }).max_tokens).toBeGreaterThan(4_000);
  });
});
