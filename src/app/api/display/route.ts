import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTodayDate } from "@/lib/queue";
import { displayEntrySelect } from "@/lib/selects";

export async function GET() {
  const date = getTodayDate();

  const called = await prisma.queueEntry.findMany({
    where: { date, status: { in: ["called", "in_progress"] } },
    select: displayEntrySelect,
    orderBy: { calledAt: "desc" },
    take: 5,
  });

  const waitingCount = await prisma.queueEntry.count({
    where: { date, status: "waiting" },
  });

  return NextResponse.json({ called, waitingCount });
}
