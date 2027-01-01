// Malaysian mobiles (01x, with 011 and 015 one digit longer) and landlines.
// Limiting the country also limits where a stranger can make the clinic send SMS.
const MY_NUMBER =
  /^\+60(?:1[02-46-9]\d{7}|1[15]\d{8}|3[2-9]\d{7}|[4-9][2-9]\d{6})$/;

/** Returns the number in E.164 form (+60…), or null if it is not a valid Malaysian number. */
export function normalizePhone(input: string): string | null {
  const compact = input.replace(/[\s().-]/g, "");
  const e164 = compact
    .replace(/^00/, "+")
    .replace(/^60/, "+60")
    .replace(/^0/, "+60")
    .replace(/^\+600/, "+60"); // "+60 (0)12…"
  return MY_NUMBER.test(e164) ? e164 : null;
}
