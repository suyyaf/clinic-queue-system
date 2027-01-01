import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTodayDate } from "@/lib/queue";
import { normalizePhone } from "@/lib/phone";
import { rateLimit, refundRateLimit } from "@/lib/rate-limit";
import { z } from "zod";

const schema = z.object({
  queueNumber: z.coerce.number().int().min(1).max(99999),
  phone: z.string().min(1).max(30),
});

const MAX_WRONG_GUESSES = 10;

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? "127.0.0.1";
  // Everyone on the clinic Wi-Fi shares one address and each open page checks
  // every 30 seconds, so this is generous. Guessing is limited per entry below.
  if (!(await rateLimit(`lookup:${ip}`, 300, 15 * 60 * 1000))) {
    return NextResponse.json(
      { error: "Too many attempts, try again later" },
      { status: 429 }
    );
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Queue number and phone required" },
      { status: 400 }
    );
  }

  // Every failure below gives the same answer, so a caller cannot tell whether
  // a phone number is registered today.
  const noMatch = () => NextResponse.json({ entry: null });

  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return noMatch();

  const date = getTodayDate();
  const entries = await prisma.queueEntry.findMany({
    where: { patientPhone: phone, date },
    select: { id: true, queueNumber: true, status: true, assignedToId: true },
    orderBy: { createdAt: "asc" },
  });
  if (entries.length === 0) return noMatch();

  // Queue numbers are small, so stop someone who knows the phone number from
  // trying them all. Keyed by entry id to keep phone numbers out of this table.
  // Counted before comparing, so parallel guesses cannot slip past.
  const missKey = `lookup-miss:${entries[0].id}`;
  if (!(await rateLimit(missKey, MAX_WRONG_GUESSES, 60 * 60 * 1000))) return noMatch();

  const entry = entries.find((e) => e.queueNumber === parsed.data.queueNumber);
  if (!entry) return noMatch();
  await refundRateLimit(missKey);

  // Count how many are ahead in the queue
  const aheadCount = await prisma.queueEntry.count({
    where: {
      date,
      status: "waiting",
      queueNumber: { lt: entry.queueNumber },
      assignedToId: entry.assignedToId || undefined,
    },
  });

  return NextResponse.json({
    entry: { queueNumber: entry.queueNumber, status: entry.status, aheadCount },
  });
}
