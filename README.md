# Shelta call swarm

A student calls once with an area, a room type and a budget. An AI agent then phones landlords in
parallel, checks what is really vacant, negotiates within the budget, and calls the student back
with confirmed rooms.

Built for the Twilio Voice AI Hackathon (Track 1) with Twilio ConversationRelay, NestJS, Next.js,
Prisma and Fireworks AI. All the code here is new; [Shelta](https://sheltahomes.com) is an existing
student housing product.

## Status

Working now:

- The caller agent, five simulated landlords, and a text-only mode where they negotiate
- Offer extraction, which only records a price the landlord said or plainly agreed to
- The database schema and a health check

Not built yet: phone calls, the dial queue, ranking, the callback to the student, and the live
board, which is only a placeholder page.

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

To run the API and the board, with `apps/api/.env` in place:

```bash
docker compose up -d
pnpm --filter api db:migrate:deploy
pnpm dev:api
```

```bash
pnpm dev:board
```

The API is on port 4000 (`/health`) and the board on port 3000.

## Checks

```bash
pnpm test && pnpm typecheck && pnpm build
```

## Layout

| Path | What it holds |
| --- | --- |
| `apps/api/src/call` | The conversation: negotiator prompt, turn loop, offer and price reading |
| `apps/api/src/personas` | The simulated landlords and what a good call finds out about each |
| `apps/api/src/sim` | The text-only mode |
| `apps/api/src/llm` | The Fireworks client |
| `apps/api/prisma` | The database schema and migrations |
| `apps/board` | The live board (Next.js) |

The simulated landlords, rooms and prices are fictional.

## License

[MIT](LICENSE)
