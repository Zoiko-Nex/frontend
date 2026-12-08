import nodemailer from "nodemailer";

// Server-side mailer: SMTP first, then Resend.
//
// It reports what actually happened. When neither transport is configured or
// both fail, `success` is false; nothing is "stored for later". Callers must
// not tell the user an email was sent unless `success` is true.
//
// Message bodies are never stored or logged: they carry temporary passwords.
// (An earlier version kept every body in memory and in
// scratch/outbox_emails/*.json, served them from an unauthenticated
// /api/email/outbox route, and answered success:true when nothing was sent.)

export interface SendMailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
  metadata?: Record<string, unknown>;
}

export interface SendMailResult {
  success: boolean;
  messageId?: string;
  transport: "smtp" | "resend" | "none";
  error?: string;
}

export async function sendMail(opts: SendMailOptions): Promise<SendMailResult> {
  const from = opts.from || process.env.EMAIL_FROM || "ZoikoNex Platform <no-reply@zoikonex.com>";
  const replyTo = opts.replyTo || process.env.EMAIL_REPLY_TO || "support@zoikonex.com";
  const errors: string[] = [];

  // 1. SMTP
  const smtpHost = process.env.SMTP_HOST;
  const smtpPort = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 587;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      const info = await transporter.sendMail({
        from,
        to: opts.to,
        replyTo,
        subject: opts.subject,
        html: opts.html,
        text: opts.text || opts.subject,
      });
      return { success: true, messageId: info.messageId, transport: "smtp" };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("SMTP send failed", { to: opts.to, subject: opts.subject, error: msg });
      errors.push(`SMTP: ${msg}`);
    }
  }

  // 2. Resend
  const resendApiKey = process.env.RESEND_API_KEY;
  if (resendApiKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendApiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: opts.to, reply_to: replyTo, subject: opts.subject, html: opts.html, text: opts.text }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        return { success: true, messageId: data?.id, transport: "resend" };
      }
      errors.push(`Resend: HTTP ${res.status}`);
      console.error("Resend send failed", { to: opts.to, subject: opts.subject, status: res.status });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`Resend: ${msg}`);
      console.error("Resend send failed", { to: opts.to, subject: opts.subject, error: msg });
    }
  }

  if (errors.length === 0) {
    errors.push("no email transport is configured (set SMTP_HOST/SMTP_USER/SMTP_PASS or RESEND_API_KEY)");
    console.error("Email not sent: no transport configured", { to: opts.to, subject: opts.subject });
  }
  return { success: false, transport: "none", error: errors.join("; ") };
}
