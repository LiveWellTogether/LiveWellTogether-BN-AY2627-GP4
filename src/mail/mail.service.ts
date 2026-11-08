import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

/** Sends email through the Gmail SMTP account set in .env. */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly from: string;
  private readonly dryRun: boolean;

  constructor(@Inject(ConfigService) config: ConfigService) {
    this.from = config.getOrThrow<string>('SMTP_FROM');
    this.dryRun = config.get('MAIL_DRY_RUN') === 'true';
    this.transporter = nodemailer.createTransport({
      host: config.getOrThrow<string>('SMTP_HOST'),
      port: Number(config.get('SMTP_PORT') ?? 587),
      secure: config.get('SMTP_SECURE') === 'true',
      auth: { user: config.getOrThrow<string>('SMTP_USER'), pass: config.getOrThrow<string>('SMTP_PASSWORD') },
    });
  }

  async sendOtp(to: string, code: string, minutes: number): Promise<void> {
    await this.send(
      to,
      'Your LiveWellTogether verification code',
      `Your verification code is ${code}.\n\nIt expires in ${minutes} minutes. If you did not try to sign in, ignore this email and consider changing your password.`,
    );
  }

  async sendPasswordReset(to: string, link: string): Promise<void> {
    await this.send(
      to,
      'Reset your LiveWellTogether password',
      `Open this link to choose a new password:\n\n${link}\n\nIf you did not ask for this, you can ignore this email.`,
    );
  }

  /** Tells the team that AI spending passed the alert level (DV-39). Holds no personal data. */
  async sendAiBudgetAlert(to: string, spentUsd: number, budgetUsd: number): Promise<void> {
    await this.send(
      to,
      'LiveWellTogether: AI spending alert',
      `Estimated DeepSeek spending this month is US$${spentUsd.toFixed(2)} of the US$${budgetUsd.toFixed(2)} budget.\n\nAI reports stop automatically when the budget is reached. Check the DeepSeek Usage page, and raise AI_MONTHLY_BUDGET_USD only if this is expected.`,
    );
  }

  private async send(to: string, subject: string, text: string): Promise<void> {
    // Development only: print the message instead of sending it. Never enable this in production.
    if (this.dryRun) {
      // The recipient is never logged; the body (code or link) is printed only outside production.
      const body = process.env.NODE_ENV === 'production' ? '' : `\n${text}`;
      this.logger.warn(`DRY RUN, not sent. To: [email]${body}`);
      return;
    }
    await this.transporter.sendMail({ from: this.from, to, subject, text });
    // Never log the message body: it holds the code or the link.
    this.logger.log(`Sent "${subject}"`);
  }
}
