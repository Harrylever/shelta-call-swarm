// Runs before any import, because the app reads its settings while loading.
const { TEST_DATABASE_URL, TEST_REDIS_URL } = process.env;
if (!TEST_DATABASE_URL || !TEST_REDIS_URL) {
  // This suite empties the database, so it never falls back to DATABASE_URL.
  throw new Error('Set TEST_DATABASE_URL and TEST_REDIS_URL to a throwaway database and Redis.');
}
// Set, these would ring real phones.
delete process.env.TWILIO_ACCOUNT_SID;
Object.assign(process.env, {
  DATABASE_URL: TEST_DATABASE_URL,
  REDIS_URL: TEST_REDIS_URL,
  PUBLIC_URL: 'https://swarm.example.com',
  TWILIO_AUTH_TOKEN: 'test-token',
  FIREWORKS_API_KEY: 'unused',
  FIREWORKS_LIVE_MODEL: 'unused',
  FIREWORKS_RANK_MODEL: 'unused',
  // Long enough for six calls to be dialled, short enough to wait for.
  RANK_AFTER_MS: '8000',
  CALLBACK_RETRY_MS: '100',
  SPEECH_MS_PER_WORD: '1',
  TWILIO_PHONE_NUMBER: '+15005550100',
});
