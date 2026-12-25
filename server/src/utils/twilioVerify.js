export const e164Pattern = /^\+[1-9]\d{7,14}$/;

export function twilioConfiguration() {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID } =
    process.env;
  return TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_VERIFY_SERVICE_SID
    ? { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID }
    : null;
}

export async function callTwilioVerify(path, fields, config) {
  const url = `https://verify.twilio.com/v2/Services/${encodeURIComponent(
    config.TWILIO_VERIFY_SERVICE_SID
  )}/${path}`;
  const authorization = Buffer.from(
    `${config.TWILIO_ACCOUNT_SID}:${config.TWILIO_AUTH_TOKEN}`
  ).toString("base64");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Basic ${authorization}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(fields),
  });
  const result = await response.json();
  return { ok: response.ok, result };
}
