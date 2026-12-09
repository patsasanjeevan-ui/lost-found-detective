import nodemailer from 'nodemailer';
import { CONFIG } from '../config.js';

/**
 * Optional SMTP Email Notification Adapter.
 * Configured via SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM.
 * Skips dispatch gracefully without error if SMTP is unconfigured.
 */
export function isSmtpConfigured() {
  const { host, user, pass, from } = CONFIG.smtp;
  return Boolean(host && user && pass && from);
}

function extractEmail(rawContact) {
  const match = String(rawContact || '').match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0] : null;
}

export async function sendRecoveryEmail({ recipientContact, subject, text }) {
  if (!isSmtpConfigured()) {
    return { sent: false, skipped: true, reason: 'SMTP not configured' };
  }

  const to = extractEmail(recipientContact);
  if (!to) {
    return { sent: false, skipped: true, reason: 'No valid email on private contact' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: CONFIG.smtp.host,
      port: CONFIG.smtp.port,
      secure: CONFIG.smtp.port === 465,
      auth: {
        user: CONFIG.smtp.user,
        pass: CONFIG.smtp.pass,
      },
    });

    await transporter.sendMail({
      from: CONFIG.smtp.from,
      to,
      subject,
      text,
    });

    return { sent: true, skipped: false };
  } catch (err) {
    console.error('[SMTP Email Warning]', err?.message || err);
    return { sent: false, skipped: false, error: 'Email delivery failed' };
  }
}
