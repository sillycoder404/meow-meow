import nodemailer from "nodemailer";

export function emailSmtpConfiguration() {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASS?.replace(/\s/g, "");
  const port = Number(process.env.SMTP_PORT || 587);
  if (
    !host ||
    !user ||
    !password ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    return null;
  }
  return {
    host,
    user,
    password,
    port,
    secure: process.env.SMTP_SECURE?.trim().toLowerCase() === "true",
    from: process.env.SMTP_FROM?.trim() || user,
  };
}

export async function sendEmailOtp(email, code, purpose, config) {
  const subject =
    purpose === "signup"
      ? "Verify your Meow Meow email"
      : "Your Meow Meow account recovery code";
  const text = [
    `Your Meow Meow verification code is ${code}.`,
    "",
    "This code expires in 10 minutes and can only be used once.",
    "If you did not request this code, you can ignore this email.",
  ].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#292447"><h1 style="font-size:22px">Meow Meow verification</h1><p>Use this one-time code to continue:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px">${code}</p><p>This code expires in 10 minutes and can only be used once.</p><p>If you did not request it, you can ignore this email.</p></div>`;
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
  });
  await transporter.sendMail({
    from: config.from,
    to: email,
    subject,
    text,
    html,
  });
}
