import { Injectable } from '@nestjs/common';
import { validateRequest } from 'twilio';
import { Config } from '../config';

@Injectable()
export class TwilioSignature {
  constructor(private readonly config: Config) {}

  /** The address Twilio is given for the relay socket, and signs. */
  get relayUrl(): string {
    return this.socketUrl('/relay');
  }

  /** The same for the simulated landlords' side of a call. */
  get simulatedRelayUrl(): string {
    return this.socketUrl('/landlord-sim/relay');
  }

  isWebhookValid(signature: string | undefined, path: string, params: object): boolean {
    return this.isValid(signature, this.config.get('PUBLIC_URL', { infer: true }) + path, params);
  }

  isSocketValid(signature: string | undefined, path: string): boolean {
    return this.isValid(signature, this.socketUrl(path), {});
  }

  private socketUrl(path: string): string {
    return this.config.get('PUBLIC_URL', { infer: true }).replace(/^http/, 'ws') + path;
  }

  private isValid(signature: string | undefined, url: string, params: object): boolean {
    const token = this.config.get('TWILIO_AUTH_TOKEN', { infer: true });
    return validateRequest(token, signature ?? '', url, params);
  }
}
