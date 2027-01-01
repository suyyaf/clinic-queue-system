import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { getTodayDate } from "@/lib/queue";
import { staffEntrySelect } from "@/lib/selects";

export async function GET(req: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const date = req.nextUrl.searchParams.get("date") || getTodayDate();
  const doctorId = req.nextUrl.searchParams.get("doctorId");

  const where: Record<string, unknown> = { date };

  if (user.role === "doctor") {
    if (!user.doctorProfileId) return NextResponse.json({ entries: [] });
    where.assignedToId = user.doctorProfileId;
  } else if (doctorId) {
    where.assignedToId = doctorId === "unassigned" ? null : doctorId;
  }

  const entries = await prisma.queueEntry.findMany({
    where,
    select: staffEntrySelect,
    orderBy: [{ queueNumber: "asc" }],
  });

  return NextResponse.json({ entries });
}
