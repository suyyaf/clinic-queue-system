// Loaded into the app under test: records SMS in a file instead of calling Twilio.
import { appendFileSync } from "node:fs";

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith("https://api.twilio.com/")) return realFetch(input, init);
  const body = new URLSearchParams(String(init.body));
  appendFileSync(process.env.FAKE_SMS_FILE, JSON.stringify(Object.fromEntries(body)) + "\n");
  return new Response("{}", { status: 201 });
};
