import nodemailer, { type SendMailOptions } from "nodemailer";
import type { Attachment } from "nodemailer/lib/mailer";
import { env } from "../../env.js";

const SMTP_HOST = env.SMTP_HOST;
const SMTP_PORT = env.SMTP_PORT;
const SMTP_USER = env.SMTP_USER;
const SMTP_PASSWORD = env.SMTP_PASSWORD;
const SMTP_EMAIL = env.SMTP_EMAIL;

interface EmailOptions {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  attachments?: Attachment[];
}

export async function sendEmail({
  to,
  subject,
  text,
  html,
  attachments = [],
}: EmailOptions): Promise<void> {
  if (!text && !html) {
    throw new Error("Either 'text' or 'html' content must be provided.");
  }

  try {
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASSWORD,
      },
      tls: SMTP_PORT === 587 ? { rejectUnauthorized: false } : undefined,
    });

    const mailOptions: SendMailOptions = {
      from: `"Payway" <${SMTP_EMAIL}>`,
      to,
      subject,
      attachments,
      ...(text ? { text } : {}),
      ...(html ? { html } : {}),
    };

    await transporter.sendMail(mailOptions);
    console.log(`Email sent successfully to ${to}`);
  } catch (error) {
    console.error("Failed to send email:", error);
    throw error;
  }
}
