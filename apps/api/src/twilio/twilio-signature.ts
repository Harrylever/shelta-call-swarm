import { Injectable } from '@nestjs/common';
import { validateRequest } from 'twilio';
import { Config } from '../config';

@Injectable()
export class TwilioSignature {
  constructor(private readonly config: Config) {}

  /** The address Twilio is given for the relay socket, and signs. */
  get relayUrl(): string {
    return `${this.config.get('PUBLIC_URL', { infer: true }).replace(/^http/, 'ws')}/relay`;
  }

  isWebhookValid(signature: string | undefined, path: string, params: object): boolean {
    return this.isValid(signature, this.config.get('PUBLIC_URL', { infer: true }) + path, params);
  }

  isRelayValid(signature: string | undefined): boolean {
    return this.isValid(signature, this.relayUrl, {});
  }

  private isValid(signature: string | undefined, url: string, params: object): boolean {
    const token = this.config.get('TWILIO_AUTH_TOKEN', { infer: true });
    return validateRequest(token, signature ?? '', url, params);
  }
}
