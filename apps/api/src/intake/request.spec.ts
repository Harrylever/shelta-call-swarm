import { applyStudentFacts, emptyRequest, isComplete, readBack, studentFactsSchema } from './request';

const today = '2027-01-11';
const facts = (partial: object) => studentFactsSchema.parse(partial);
const full = { area: 'Bosso', roomType: 'self-con' as const, budgetMaxNgn: 250_000, moveInBy: '2027-01-31' };

describe('applyStudentFacts', () => {
  it('records what the student said', () => {
    const request = applyStudentFacts(
      emptyRequest(),
      facts({ area: 'Bosso', roomType: 'self-con', budgetMaxNgn: 250_000, moveInBy: '2027-01-31' }),
      { agent: 'What do you need?', student: 'A self-con in Bosso, 250k, by end of January' },
      today,
    );
    expect(request).toEqual(full);
  });

  it('drops a budget the student never said', () => {
    const request = applyStudentFacts(emptyRequest(), facts({ budgetMaxNgn: 300_000 }), {
      agent: 'What is your budget?',
      student: 'Not much',
    }, today);
    expect(request.budgetMaxNgn).toBeNull();
  });

  it('drops a move-in date that has passed', () => {
    const request = applyStudentFacts(emptyRequest(), facts({ moveInBy: '2026-02-01' }), {
      agent: '',
      student: 'February',
    }, today);
    expect(request.moveInBy).toBeNull();
  });

  it('lets the student change their mind', () => {
    const request = applyStudentFacts(full, facts({ budgetMaxNgn: 300_000 }), {
      agent: '',
      student: 'Actually make it 300k',
    }, today);
    expect(request).toEqual({ ...full, budgetMaxNgn: 300_000 });
  });
});

it('is complete only when all four are known', () => {
  expect(isComplete(full)).toBe(true);
  for (const key of Object.keys(full)) expect(isComplete({ ...full, [key]: null })).toBe(false);
});

describe('readBack', () => {
  it('repeats the request and asks before any landlord is called', () => {
    expect(readBack(full)).toBe(
      'So, a self-con in Bosso, for up to 250,000 naira a year, by 31 January. I will phone landlords for you now and call you back on this number. Shall I go ahead?',
    );
  });
  it('reads naturally when any room will do', () => {
    expect(readBack({ ...full, roomType: 'any' })).toContain('So, any kind of room in Bosso');
    expect(readBack({ ...full, area: 'any' })).toContain('a self-con anywhere in Minna, for');
  });
});
