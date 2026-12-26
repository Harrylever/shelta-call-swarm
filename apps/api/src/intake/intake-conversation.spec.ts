import { IntakeConversation, type IntakeModel } from './intake-conversation';
import type { StudentFacts } from './request';

const all: StudentFacts = {
  area: 'Bosso',
  roomType: 'self-con',
  budgetMaxNgn: 250_000,
  moveInBy: '2027-01-31',
};
const ASK = 'A self-con in Bosso for 250k by the end of January';

function setUp(options: {
  facts?: Record<string, StudentFacts>;
  reply?: IntakeModel['reply'];
  confirm?: () => Promise<string>;
}) {
  const said: string[] = [];
  const confirm = jest.fn(options.confirm ?? (() => Promise.resolve('Calling now. Goodbye.')));
  const conversation = new IntakeConversation({
    model: {
      reply:
        options.reply ??
        async function* () {
          yield 'Which area?';
        },
      extract: ({ student }) => Promise.resolve(options.facts?.[student] ?? {}),
    },
    today: '2027-01-11',
    say: (text) => said.push(text),
    confirm,
  });
  return { conversation, confirm, spoken: () => said.join('').trim(), clear: () => said.splice(0) };
}

describe('IntakeConversation', () => {
  it('opens by saying it is an AI', () => {
    expect(setUp({}).conversation.turns[0].text).toContain('AI assistant');
  });

  it('keeps asking while something is missing', async () => {
    const { conversation, spoken } = setUp({});
    expect(await conversation.hear('I need a room')).toBeNull();
    expect(spoken()).toBe('Which area?');
  });

  it('reads the request back in fixed words, and calls nobody until the student agrees', async () => {
    const { conversation, confirm, spoken, clear } = setUp({
      facts: { [ASK]: { ...all, agreed: true }, yes: { agreed: true } },
    });
    await conversation.hear(ASK);
    expect(spoken()).toContain('Shall I go ahead?');
    expect(confirm).not.toHaveBeenCalled();

    clear();
    expect(await conversation.hear('yes')).toBe('confirmed');
    expect(confirm).toHaveBeenCalledWith(all);
    expect(spoken()).toBe('Calling now. Goodbye.');
  });

  it('reads it back again when the student changes something', async () => {
    const { conversation, confirm, spoken, clear } = setUp({
      facts: { [ASK]: all, 'yes but 300k': { budgetMaxNgn: 300_000, agreed: true } },
    });
    await conversation.hear(ASK);
    clear();
    await conversation.hear('yes but 300k');
    expect(spoken()).toContain('300,000 naira');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('confirms once, whatever is said after', async () => {
    const { conversation, confirm } = setUp({ facts: { [ASK]: all, yes: { agreed: true } } });
    await conversation.hear(ASK);
    await Promise.all([conversation.hear('yes'), conversation.hear('yes')]);
    await conversation.hear('yes');
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('keeps only what the student heard of an interrupted reply', async () => {
    const { conversation } = setUp({
      reply: async function* () {
        yield 'Which area do you want to live in?';
      },
    });
    await conversation.hear('hi');
    conversation.interrupt('Which area');
    expect(conversation.turns.at(-1)).toMatchObject({ text: 'Which area', interrupted: true });
  });

  it('stops talking when the student cuts in, but keeps what they had said', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { conversation, spoken } = setUp({
      facts: { [ASK]: { area: 'Bosso' } },
      reply: async function* () {
        yield 'One ';
        await gate;
        yield 'two';
      },
    });
    const first = conversation.hear(ASK);
    await new Promise((resolve) => setTimeout(resolve, 5));
    conversation.interrupt('One');
    release();
    await first;
    expect(spoken()).toBe('One');
    expect(conversation.request.area).toBe('Bosso');
  });

  it('ends when the model says goodbye', async () => {
    const { conversation, spoken } = setUp({
      reply: async function* () {
        yield 'No problem, goodbye. <END>';
      },
    });
    expect(await conversation.hear('forget it')).toBe('abandoned');
    expect(spoken()).toBe('No problem, goodbye.');
  });

  it('asks again after one failure and gives up after a second', async () => {
    const { conversation, spoken, clear } = setUp({
      reply: async function* () {
        throw new Error('429');
      },
    });
    expect(await conversation.hear('hi')).toBeNull();
    expect(spoken()).toContain('say that again');
    clear();
    expect(await conversation.hear('hi')).toBe('failed');
    expect(spoken()).toContain('Goodbye');
  });

  it('apologises when the calls cannot be started', async () => {
    const { conversation, spoken, clear } = setUp({
      facts: { [ASK]: all, yes: { agreed: true } },
      confirm: () => Promise.reject(new Error('no redis')),
    });
    await conversation.hear(ASK);
    clear();
    expect(await conversation.hear('yes')).toBe('failed');
    expect(spoken()).toContain('Goodbye');
  });
});
