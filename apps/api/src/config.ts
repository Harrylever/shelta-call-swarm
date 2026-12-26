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
  FIREWORKS_RANK_MODEL: z.string().min(1),
  /** The account and number that ring students back. Without them, `pnpm phone` is rung. */
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_PHONE_NUMBER: z.string().optional(),
  /** Slow landlord calls are not waited for after this. The student was told five minutes. */
  RANK_AFTER_MS: z.coerce.number().default(4 * 60_000),
  CALLBACK_RETRY_MS: z.coerce.number().default(60_000),
  MAX_CALL_MS: z.coerce.number().default(5 * 60_000),
  /** How long a spoken word takes, to let a goodbye finish before hanging up. */
  SPEECH_MS_PER_WORD: z.coerce.number().default(400),
}).refine((env) => !env.TWILIO_ACCOUNT_SID || env.TWILIO_PHONE_NUMBER, {
  message: 'Needed with TWILIO_ACCOUNT_SID',
  path: ['TWILIO_PHONE_NUMBER'],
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
