import { isFictional, TwilioPhone } from './phone';

function twilio() {
  const create = jest.fn(() => Promise.resolve({ sid: 'CA1' }));
  const update = jest.fn(() => Promise.resolve());
  const calls = Object.assign(
    jest.fn(() => ({ update })),
    { create },
  );
  return { calls, create, update };
}
const publicUrl = 'https://swarm.example.com';
const placed = {
  to: '+12025550123',
  from: '+12025550100',
  twiml: '<Response/>',
  timeLimit: 300,
  statusCallback: `${publicUrl}/twilio/status?leg=leg1`,
};

it('rings the student from our number, with a time limit and a status report', async () => {
  const { calls, create } = twilio();
  const phone = new TwilioPhone(calls, '+12025550100', publicUrl);
  await expect(phone.callStudent('+12025550123', '<Response/>', 'leg1')).resolves.toBe('CA1');
  expect(create).toHaveBeenCalledWith(placed);
});

it('rings a landlord for a shorter time, and listens for voicemail in the background', async () => {
  const { calls, create } = twilio();
  const phone = new TwilioPhone(calls, '+12025550100', publicUrl);
  await phone.callLandlord('+12025550123', '<Response/>', 'leg1', { detectVoicemail: true });
  expect(create).toHaveBeenCalledWith({
    ...placed,
    timeout: 30,
    machineDetection: 'Enable',
    asyncAmd: 'true',
    asyncAmdStatusCallback: `${publicUrl}/twilio/answered-by?leg=leg1`,
  });
});

it('does not take a simulated landlord for a machine', async () => {
  const { calls, create } = twilio();
  const phone = new TwilioPhone(calls, '+12025550100', publicUrl);
  await phone.callLandlord('+12025550123', '<Response/>', 'leg1', { detectVoicemail: false });
  expect(create).toHaveBeenCalledWith({ ...placed, timeout: 30 });
});

it('hangs up a call by its SID', async () => {
  const { calls, update } = twilio();
  await new TwilioPhone(calls, '+12025550100', publicUrl).hangUp('CA9');
  expect(calls).toHaveBeenCalledWith('CA9');
  expect(update).toHaveBeenCalledWith({ status: 'completed' });
});

it('knows the numbers kept for fiction, which must never be dialled', () => {
  expect(isFictional('+12025550101')).toBe(true);
  expect(isFictional('+12025550201')).toBe(false);
  expect(isFictional('+2348031234567')).toBe(false);
});
