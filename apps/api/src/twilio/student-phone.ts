import { randomUUID } from 'node:crypto';

/** Twilio cuts the call off after this. */
const CALL_LIMIT_SECONDS = 300;

/** Rings a student. */
export abstract class StudentPhone {
  /** Starts the call and returns its SID, before anyone picks up. */
  abstract call(to: string, twiml: string, legId: string): Promise<string>;
}

interface TwilioCalls {
  create(options: {
    to: string;
    from: string;
    twiml: string;
    timeLimit: number;
    statusCallback: string;
  }): Promise<{ sid: string }>;
}

export class TwilioPhone extends StudentPhone {
  constructor(
    private readonly calls: TwilioCalls,
    private readonly from: string,
    private readonly publicUrl: string,
  ) {
    super();
  }

  async call(to: string, twiml: string, legId: string): Promise<string> {
    const { sid } = await this.calls.create({
      to,
      from: this.from,
      twiml,
      timeLimit: CALL_LIMIT_SECONDS,
      statusCallback: `${this.publicUrl}/twilio/status?leg=${legId}`,
    });
    return sid;
  }
}

/** Where `pnpm phone` waits to be rung. */
export const LOCAL_PHONE_URL = 'http://127.0.0.1:4010';

/** Rings `pnpm phone` instead of a real phone. Used when no Twilio account is set. */
export class LocalPhone extends StudentPhone {
  async call(to: string, twiml: string, legId: string): Promise<string> {
    const callSid = `CAlocal${randomUUID()}`;
    const response = await fetch(LOCAL_PHONE_URL, {
      method: 'POST',
      body: JSON.stringify({ to, twiml, legId, callSid }),
    }).catch(() => undefined);
    if (!response?.ok) throw new Error('No Twilio account is set, and `pnpm phone` is not running');
    return callSid;
  }
}
