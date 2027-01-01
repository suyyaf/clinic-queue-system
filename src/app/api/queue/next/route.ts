import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { getTodayDate } from "@/lib/queue";
import { claimSmsSlot } from "@/lib/notify";
import { staffEntrySelect } from "@/lib/selects";
import { sendSms, buildQueueMessage } from "@/lib/sms";

export async function POST() {
  const user = await getSession();
  if (!user || user.role !== "doctor") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Without a profile id the filters below would match other doctors' patients.
  const doctorProfileId = user.doctorProfileId;
  if (!doctorProfileId) {
    return NextResponse.json({ error: "No doctor profile" }, { status: 403 });
  }

  const date = getTodayDate();

  // Claim the next waiting patient atomically: a conditional update (status
  // still "waiting") inside a transaction means a concurrent call from a
  // second tab/click will block on the row lock and then see the row is no
  // longer "waiting", so only one request can ever claim a given patient.
  const claimedId = await prisma.$transaction(async (tx) => {
    await tx.queueEntry.updateMany({
      where: {
        assignedToId: doctorProfileId,
        date,
        status: "in_progress",
      },
      data: { status: "done", doneAt: new Date() },
    });

    const next = await tx.queueEntry.findFirst({
      where: {
        assignedToId: doctorProfileId,
        date,
        status: "waiting",
      },
      orderBy: { queueNumber: "asc" },
    });

    if (!next) return null;

    const claim = await tx.queueEntry.updateMany({
      where: { id: next.id, status: "waiting" },
      data: { status: "called", calledAt: new Date() },
    });

    return claim.count === 1 ? next.id : null;
  });

  if (!claimedId) {
    return NextResponse.json({ entry: null, message: "No more patients in queue" });
  }

  const maySendSms = await claimSmsSlot(claimedId);

  const updated = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: claimedId },
    select: staffEntrySelect,
  });

  if (maySendSms) {
    const message = buildQueueMessage(updated.queueNumber, "called");
    await sendSms({ to: updated.patientPhone, message });
  }

  return NextResponse.json({ entry: updated });
}
