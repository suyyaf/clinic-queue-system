import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { publicDoctorSelect } from "@/lib/selects";

export async function GET() {
  const doctors = await prisma.doctorProfile.findMany({
    where: { user: { active: true } },
    select: publicDoctorSelect,
    orderBy: { user: { name: "asc" } },
  });

  return NextResponse.json({ doctors });
}
