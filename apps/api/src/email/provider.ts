import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  meta?: Record<string, string>;
}

export interface EmailProvider {
  readonly name: string;
  send(message: OutgoingEmail): Promise<{ sent: boolean; error?: string }>;
}

// Dev/test outbox for verifying token flows without SMTP (never stores passwords)
export const devEmailOutbox: OutgoingEmail[] = [];

class ConsoleEmailProvider implements EmailProvider {
  readonly name = 'console';
  async send(message: OutgoingEmail): Promise<{ sent: boolean }> {
    devEmailOutbox.push(message);
    if (devEmailOutbox.length > 50) devEmailOutbox.shift();
    logger.info({ to: message.to, subject: message.subject }, 'Dev email captured in outbox');
    return { sent: true };
  }
}

class ResendEmailProvider implements EmailProvider {
  readonly name = 'resend';
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: OutgoingEmail): Promise<{ sent: boolean; error?: string }> {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
      });
      if (!res.ok) {
        return { sent: false, error: `Resend HTTP ${res.status}` };
      }
      return { sent: true };
    } catch (err) {
      return { sent: false, error: err instanceof Error ? err.message : 'Resend error' };
    }
  }
}

class BrevoEmailProvider implements EmailProvider {
  readonly name = 'brevo';
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: OutgoingEmail): Promise<{ sent: boolean; error?: string }> {
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': this.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { email: this.from, name: 'CodeAtlas AI' },
          to: [{ email: message.to }],
          subject: message.subject,
          textContent: message.text,
          htmlContent: message.html,
        }),
      });
      if (!res.ok) {
        return { sent: false, error: `Brevo HTTP ${res.status}` };
      }
      return { sent: true };
    } catch (err) {
      return { sent: false, error: err instanceof Error ? err.message : 'Brevo error' };
    }
  }
}

export function getEmailProvider(): EmailProvider {
  const env = getEnv();
  if (env.EMAIL_PROVIDER === 'resend' && env.EMAIL_API_KEY) {
    return new ResendEmailProvider(env.EMAIL_API_KEY, env.EMAIL_FROM);
  }
  if (env.EMAIL_PROVIDER === 'brevo' && env.EMAIL_API_KEY) {
    return new BrevoEmailProvider(env.EMAIL_API_KEY, env.EMAIL_FROM);
  }
  return new ConsoleEmailProvider();
}
