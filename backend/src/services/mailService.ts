import nodemailer from "nodemailer";

const SMTP_HOST = process.env.SMTP_HOST || "smtp.gmail.com";
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PASS = process.env.SMTP_PASS || "";

export function isEmailOtpConfigured(): boolean {
  return Boolean(SMTP_USER && SMTP_PASS);
}

export async function sendOtpEmail(params: {
  to: string;
  username: string;
  otpCode: string;
  deviceName: string;
  clientIp: string;
}): Promise<boolean> {
  if (!isEmailOtpConfigured()) {
    return false;
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });

  await transporter.sendMail({
    from: `"Didinova DevOps" <${SMTP_USER}>`,
    to: params.to,
    subject: `[Didinova DevOps] Verification Code: ${params.otpCode}`,
    html: `
      <div style="font-family:Segoe UI,Arial,sans-serif;background:#0b0f19;color:#e2e8f0;padding:24px;border-radius:10px;max-width:480px;">
        <h2 style="margin:0 0 12px;color:#fff;">New Device Login Verification</h2>
        <p style="margin:0 0 16px;color:#94a3b8;font-size:14px;">
          Account <b>${params.username}</b> attempted to sign in from an unrecognized device:
        </p>
        <div style="background:#111827;border:1px solid #1f2937;padding:14px;border-radius:8px;margin-bottom:16px;font-size:13px;">
          <div><b>Device:</b> ${params.deviceName}</div>
          <div><b>Client IP:</b> ${params.clientIp}</div>
        </div>
        <div style="font-size:28px;font-weight:700;letter-spacing:6px;color:#60a5fa;background:#0f172a;padding:14px;text-align:center;border-radius:8px;border:1px solid #3b82f6;">
          ${params.otpCode}
        </div>
        <p style="margin:16px 0 0;color:#64748b;font-size:12px;">
          This code expires in 10 minutes. If this was not you, change your password immediately.
        </p>
      </div>
    `,
  });

  return true;
}

export async function sendGameOtpEmail(params: {
  to: string;
  otpCode: string;
  clientIp: string;
}): Promise<boolean> {
  if (!isEmailOtpConfigured()) {
    return false;
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });

  await transporter.sendMail({
    from: `"Elevator Survival" <${SMTP_USER}>`,
    to: params.to,
    subject: `[Elevator Survival] Access Verification Code: ${params.otpCode}`,
    html: `
      <div style="font-family:Segoe UI,Arial,sans-serif;background:#090d16;color:#e2e8f0;padding:24px;border-radius:10px;max-width:480px;">
        <h2 style="margin:0 0 12px;color:#fff;">Elevator Survival Access Code</h2>
        <p style="margin:0 0 16px;color:#94a3b8;font-size:14px;">
          Use the 6-digit verification code below to unlock access from IP <b>${params.clientIp}</b>:
        </p>
        <div style="font-size:28px;font-weight:700;letter-spacing:6px;color:#34d399;background:#0f172a;padding:14px;text-align:center;border-radius:8px;border:1px solid #10b981;">
          ${params.otpCode}
        </div>
        <p style="margin:16px 0 0;color:#64748b;font-size:12px;">
          This code expires in 10 minutes and is bound to your current IP address.
        </p>
      </div>
    `,
  });

  return true;
}

export async function sendGameAccessApprovedEmail(params: {
  to: string;
  testerName?: string;
  approvedIps: string[];
}): Promise<boolean> {
  if (!isEmailOtpConfigured()) {
    return false;
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });

  await transporter.sendMail({
    from: `"Elevator Survival" <${SMTP_USER}>`,
    to: params.to,
    subject: "[Elevator Survival] Your Test Access Has Been Approved",
    html: `
      <div style="font-family:Segoe UI,Arial,sans-serif;background:#090d16;color:#e2e8f0;padding:24px;border-radius:10px;max-width:520px;">
        <h2 style="margin:0 0 12px;color:#34d399;">Access Approved</h2>
        <p style="margin:0 0 14px;color:#cbd5e1;font-size:14px;">
          Hi <b>${params.testerName || params.to}</b>, your access request for <b>Elevator Survival</b> has been approved.
        </p>
        <div style="background:#111827;border:1px solid #1f2937;padding:14px;border-radius:8px;margin-bottom:16px;font-size:12px;">
          <div style="margin-bottom:6px;color:#94a3b8;">Whitelisted IPs:</div>
          <div style="font-family:monospace;color:#38bdf8;">${params.approvedIps.join("<br/>") || "Active"}</div>
        </div>
        <a href="https://elevator.didinova.com/" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;font-size:13px;">
          Open Elevator Survival
        </a>
      </div>
    `,
  });

  return true;
}
