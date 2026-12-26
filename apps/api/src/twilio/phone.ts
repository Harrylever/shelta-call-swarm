import { randomUUID } from 'node:crypto';

/** Twilio cuts the call off after this. */
const CALL_LIMIT_SECONDS = 300;
/** A landlord who has not picked up by then would hold up the student's callback. */
const LANDLORD_RING_SECONDS = 30;

/** US numbers kept for fiction. Nobody can be reached on one. */
export const isFictional = (phone: string) => /^\+1\d{3}55501\d\d$/.test(phone);

/** Places calls. Each returns the call's SID before anyone picks up. */
export abstract class Phone {
  abstract callStudent(to: string, twiml: string, legId: string): Promise<string>;
  abstract callLandlord(
    to: string,
    twiml: string,
    legId: string,
    options: { detectVoicemail: boolean },
  ): Promise<string>;
  abstract hangUp(callSid: string): Promise<void>;
}

interface CallOptions {
  to: string;
  from: string;
  twiml: string;
  timeLimit: number;
  statusCallback: string;
  timeout?: number;
  machineDetection?: string;
  asyncAmd?: string;
  asyncAmdStatusCallback?: string;
}
interface TwilioCalls {
  create(options: CallOptions): Promise<{ sid: string }>;
  (sid: string): { update(change: { status: 'completed' }): Promise<unknown> };
}

export class TwilioPhone extends Phone {
  constructor(
    private readonly calls: TwilioCalls,
    private readonly from: string,
    private readonly publicUrl: string,
  ) {
    super();
  }

  callStudent(to: string, twiml: string, legId: string): Promise<string> {
    return this.place(to, twiml, legId);
  }

  callLandlord(
    to: string,
    twiml: string,
    legId: string,
    { detectVoicemail }: { detectVoicemail: boolean },
  ): Promise<string> {
    return this.place(to, twiml, legId, {
      timeout: LANDLORD_RING_SECONDS,
      // In the background, so a person who picks up is not kept waiting.
      ...(detectVoicemail && {
        machineDetection: 'Enable',
        asyncAmd: 'true',
        asyncAmdStatusCallback: `${this.publicUrl}/twilio/answered-by?leg=${legId}`,
      }),
    });
  }

  async hangUp(callSid: string): Promise<void> {
    await this.calls(callSid).update({ status: 'completed' });
  }

  private async place(
    to: string,
    twiml: string,
    legId: string,
    extra: Partial<CallOptions> = {},
  ): Promise<string> {
    const { sid } = await this.calls.create({
      to,
      from: this.from,
      twiml,
      timeLimit: CALL_LIMIT_SECONDS,
      statusCallback: `${this.publicUrl}/twilio/status?leg=${legId}`,
      ...extra,
    });
    return sid;
  }
}

/** Where `pnpm phone` waits to be rung. */
export const LOCAL_PHONE_URL = 'http://127.0.0.1:4010';

/** Rings `pnpm phone` instead of a real phone. Used when no Twilio account is set. */
export class LocalPhone extends Phone {
  async callStudent(to: string, twiml: string, legId: string): Promise<string> {
    const callSid = `CAlocal${randomUUID()}`;
    const response = await fetch(LOCAL_PHONE_URL, {
      method: 'POST',
      body: JSON.stringify({ to, twiml, legId, callSid }),
    }).catch(() => undefined);
    if (!response?.ok) throw new Error('No Twilio account is set, and `pnpm phone` is not running');
    return callSid;
  }

  callLandlord(): Promise<string> {
    return Promise.reject(new Error('Calling a landlord’s phone needs a Twilio account'));
  }

  hangUp(): Promise<void> {
    return Promise.resolve();
  }
}
