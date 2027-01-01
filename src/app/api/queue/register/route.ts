import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { getTodayDate, formatQueueNumber, STATUS_LABELS } from "@/lib/queue";
import { getNextQueueNumber } from "@/lib/queue-server";
import { normalizePhone } from "@/lib/phone";
import { z } from "zod";
import { rateLimit } from "@/lib/rate-limit";
import { sendSms, buildRegisteredMessage } from "@/lib/sms";

const schema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().min(7).max(30),
  doctorId: z.string().max(50).optional(),
});

const MAX_PER_NUMBER_PER_DAY = 3;
const MAX_PER_STAFF_PER_HOUR = 120;
const MAX_PUBLIC_SMS_PER_DAY = 200;

export async function POST(req: NextRequest) {
  const session = await getSession();
  const isStaff = session?.role === "admin" || session?.role === "reception";

  const ip = req.headers.get("x-forwarded-for") ?? "127.0.0.1";
  const allowed = isStaff
    ? await rateLimit(`register-staff:${session.id}`, MAX_PER_STAFF_PER_HOUR, 60 * 60 * 1000)
    : await rateLimit(`register:${ip}`, 20, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many attempts, try again later" },
      { status: 429 }
    );
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const { name, doctorId } = parsed.data;
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) {
    return NextResponse.json(
      { error: "Enter a valid Malaysian phone number" },
      { status: 400 }
    );
  }

  if (doctorId) {
    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, user: { active: true } },
      select: { id: true },
    });
    if (!doctor) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }
  }

  const date = getTodayDate();

  const result = await prisma.$transaction(async (tx) => {
    // One registration at a time per number, so parallel requests cannot all
    // pass the checks below.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${phone}))`;

    const today = await tx.queueEntry.findMany({
      where: { patientPhone: phone, date },
      select: { queueNumber: true, status: true },
    });
    const active = today.find((e) =>
      ["waiting", "called", "in_progress"].includes(e.status)
    );
    const atNumberCap = today.length >= MAX_PER_NUMBER_PER_DAY;
    if (active || (!isStaff && atNumberCap)) return { entry: null, active, atNumberCap };

    const entry = await tx.queueEntry.create({
      data: {
        queueNumber: await getNextQueueNumber(tx, date),
        patientName: name,
        patientPhone: phone,
        assignedToId: doctorId || null,
        date,
      },
      select: { queueNumber: true, patientName: true },
    });
    return { entry, active, atNumberCap };
  });
  const { entry, active, atNumberCap } = result;

  if (!entry) {
    if (isStaff && active) {
      const number = formatQueueNumber(active.queueNumber);
      return NextResponse.json(
        { error: `This number is already in the queue as #${number} (${STATUS_LABELS[active.status]})` },
        { status: 409 }
      );
    }
    // Says nothing about the existing entry: the caller may not own the number.
    return NextResponse.json(
      { error: "We couldn't register this number. Please ask at reception." },
      { status: 409 }
    );
  }

  // Past a cap registration still works, it just sends no SMS.
  const maySendSms =
    !atNumberCap &&
    (isStaff ||
      (await rateLimit(`public-sms:${date}`, MAX_PUBLIC_SMS_PER_DAY, 24 * 60 * 60 * 1000)));
  if (maySendSms) {
    await sendSms({ to: phone, message: buildRegisteredMessage(entry.queueNumber) });
  }

  return NextResponse.json(entry);
}
