import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  /** Where Twilio reaches this service, with no path. Signatures are checked against it. */
  PUBLIC_URL: z.url().transform((url) => new URL(url).origin),
  TWILIO_AUTH_TOKEN: z.string().min(1),
  FIREWORKS_API_KEY: z.string().min(1),
  FIREWORKS_LIVE_MODEL: z.string().min(1),
  /** How long a spoken word takes, to let a goodbye finish before hanging up. */
  SPEECH_MS_PER_WORD: z.coerce.number().default(400),
});
export type Env = z.infer<typeof schema>;

export function validateEnv(env: Record<string, unknown>): Env {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`Check apps/api/.env:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

/** Validated settings, so reading one never gives undefined. */
export class Config extends ConfigService<Env, true> {}
