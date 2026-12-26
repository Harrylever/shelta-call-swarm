import { TwilioPhone } from './student-phone';

it('rings the student from our number, with a time limit and a status report', async () => {
  const create = jest.fn(() => Promise.resolve({ sid: 'CA1' }));
  const phone = new TwilioPhone({ create }, '+12025550100', 'https://swarm.example.com');
  await expect(phone.call('+12025550123', '<Response/>', 'leg1')).resolves.toBe('CA1');
  expect(create).toHaveBeenCalledWith({
    to: '+12025550123',
    from: '+12025550100',
    twiml: '<Response/>',
    timeLimit: 300,
    statusCallback: 'https://swarm.example.com/twilio/status?leg=leg1',
  });
});
