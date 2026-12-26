# Shelta call swarm

A student calls once with an area, a room type and a budget. An AI agent then phones landlords in
parallel, checks what is really vacant, negotiates within the budget, and calls the student back
with confirmed rooms.

Built for the Twilio Voice AI Hackathon (Track 1) with Twilio ConversationRelay, NestJS, Next.js,
Prisma and Fireworks AI. All the code here is new; [Shelta](https://sheltahomes.com) is an existing
student housing product.

## Status

Working now:

- The student's intake call over Twilio ConversationRelay: it takes the request, reads it back, and
  calls nobody until the student says yes
- A queue that dials one landlord a second, up to eight. For now it only reaches the simulated
  landlords, in text
- The caller agent, five simulated landlords, and a text-only mode where they negotiate
- Offer extraction, which only records a price the landlord said or plainly agreed to
- Ranking: code keeps the rooms within budget and free in time, and a model orders them. It starts
  when the last landlord call ends, or after four minutes
- The callback: the student hears up to three rooms, picks one and a time, and the inspection request
  is saved after their yes. A missed callback is tried once more
- The live board: every call on one page as it happens, with each landlord's price against the
  student's budget. It shows no phone numbers and none of the student's own call
- Limits on the public line: 3 searches a day per caller and 20 in all, and only numbers it can ring
  back (US, Canada, Nigeria)

Tested with a stand-in for Twilio, not yet with a real phone call. Not built yet: landlord calls
over the phone, and telling the landlord about an inspection request.

## Run it

Needs Node 22 or later, pnpm and Docker.

```bash
pnpm install
```

Try the simulation with no keys, database or network. It replays hand-written calls through the
real call loop:

```bash
pnpm sim --offline
```

For real negotiations, copy `apps/api/.env.example` to `apps/api/.env`, set `FIREWORKS_API_KEY`,
then:

```bash
pnpm sim
```

Each call is checked against what that landlord was hiding, and the command fails if one is missed.
One run makes about 100 model requests in 15 seconds, so runs back to back can hit Fireworks' rate
limit. Options: `--persona musa`, `--budget 250000`, `--move-in-by 2027-01-31`, `--today 2027-01-11`.

To run the whole service, with `apps/api/.env` in place:

```bash
docker compose up -d
pnpm --filter api db:migrate:deploy
pnpm --filter api db:seed
pnpm dev:api
```

Then call it without a phone, and stay for the callback. This does what Twilio does, with typed lines
in place of speech:

```bash
pnpm phone
```

Watch the calls on the board, at http://localhost:3000:

```bash
pnpm dev:board
```

The API is on port 4000 (`/health`) and the board on port 3000.

To take real calls, set `PUBLIC_URL` to the service's public https address and `TWILIO_AUTH_TOKEN` to
the account's token, and point the Twilio number's voice webhook at `POST /twilio/voice`. For callbacks to ring real phones,
also set `TWILIO_ACCOUNT_SID` and `TWILIO_PHONE_NUMBER`.

## Checks

```bash
pnpm test && pnpm typecheck && pnpm build
```

The end-to-end tests need a throwaway Postgres database, which they empty, and Redis. Set
`TEST_DATABASE_URL` (with the migrations applied) and `TEST_REDIS_URL`, then:

```bash
pnpm --filter api test:e2e
```

## Layout

| Path | What it holds |
| --- | --- |
| `apps/api/src/call` | The conversation: negotiator prompt, turn loop, offer and price reading |
| `apps/api/src/intake` | The student's call: what they need, the read-back, their yes |
| `apps/api/src/swarm` | Who may be called, the daily limits, the dial queue |
| `apps/api/src/ranking` | Which rooms fit, and in what order |
| `apps/api/src/callback` | The call back to the student, and the inspection request |
| `apps/api/src/twilio` | The voice webhook and the ConversationRelay socket |
| `apps/api/src/personas` | The simulated landlords and what a good call finds out about each |
| `apps/api/src/sim` | The text-only mode |
| `apps/api/src/llm` | The Fireworks client |
| `apps/api/prisma` | The database schema and migrations |
| `apps/board` | The live board (Next.js) |

The simulated landlords, rooms and prices are fictional.

## License

[MIT](LICENSE)
