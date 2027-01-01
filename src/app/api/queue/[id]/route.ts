import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { claimSmsSlot } from "@/lib/notify";
import { staffEntrySelect } from "@/lib/selects";
import { sendSms, buildQueueMessage } from "@/lib/sms";

const schema = z.strictObject({
  status: z.enum(["waiting", "called", "in_progress", "done", "no_show"]).optional(),
  assignedToId: z.string().min(1).max(50).nullable().optional(),
  notes: z.string().max(1000).optional(),
  sendNotification: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  const isDoctor = user.role === "doctor";
  if (isDoctor && !user.doctorProfileId) return notFound();

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }
  const { status, assignedToId, notes, sendNotification } = parsed.data;

  // Doctors only reach their own patients. Used for every query below, so a
  // patient reassigned mid-request is also out of reach.
  const { id } = await context.params;
  const scope = isDoctor ? { id, assignedToId: user.doctorProfileId } : { id };

  const entry = await prisma.queueEntry.findUnique({ where: scope });
  if (!entry) return notFound();

  if (assignedToId !== undefined) {
    if (isDoctor) {
      return NextResponse.json({ error: "Only reception can reassign" }, { status: 403 });
    }
    if (assignedToId) {
      const doctor = await prisma.doctorProfile.findUnique({
        where: { id: assignedToId },
        select: { id: true },
      });
      if (!doctor) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }
  }

  const now = new Date();
  let maySendSms = false;
  if (sendNotification || status === "called") {
    maySendSms = await claimSmsSlot(id);
    if (!maySendSms && sendNotification) {
      return NextResponse.json(
        { error: "An SMS was just sent. Try again in a minute." },
        { status: 429 }
      );
    }
  }

  let updated;
  try {
    updated = await prisma.queueEntry.update({
      where: scope,
      data: {
        status,
        assignedToId,
        notes,
        ...(status === "called" ? { calledAt: now } : {}),
        ...(status === "done" || status === "no_show" ? { doneAt: now } : {}),
      },
      select: staffEntrySelect,
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") {
      return notFound();
    }
    throw e;
  }

  if (maySendSms) {
    const type = status === "called" ? "called" : "reminder";
    await sendSms({
      to: entry.patientPhone,
      message: buildQueueMessage(entry.queueNumber, type),
    });
  }

  return NextResponse.json({ entry: updated });
}
