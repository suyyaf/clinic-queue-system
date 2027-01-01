import { formatQueueNumber } from "./queue";

export interface SmsPayload {
  to: string;
  message: string;
}

export async function sendSms({ to, message }: SmsPayload): Promise<boolean> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;

  if (!accountSid || !authToken || !from) {
    // No number or message text here: logs must not hold patient data.
    console.log("[SMS MOCK] Twilio is not configured, message not sent");
    return true;
  }

  try {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
    const body = new URLSearchParams({ From: from, To: to, Body: message });

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });

    return res.ok;
  } catch {
    console.error("[SMS] Failed to send SMS");
    return false;
  }
}

// Messages leave out the patient name: anyone can type one at registration, so
// including it would let strangers send their own text through the clinic.
export function buildQueueMessage(queueNumber: number, type: "called" | "reminder") {
  const number = formatQueueNumber(queueNumber);
  if (type === "called") {
    return `Queue #${number} is now being called. Please proceed to the consultation room.`;
  }
  return `Reminder: your queue #${number} will be called soon. Please be ready.`;
}

export function buildRegisteredMessage(queueNumber: number) {
  return `You are registered at the clinic. Your queue number is #${formatQueueNumber(queueNumber)}. We will SMS you when it's your turn.`;
}
