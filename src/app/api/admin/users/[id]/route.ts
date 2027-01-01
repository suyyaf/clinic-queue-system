import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession, hashPassword } from "@/lib/auth";

const schema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  active: z.boolean().optional(),
  password: z.string().min(6).optional(),
  specialty: z.string().max(100).optional(),
  roomNumber: z.string().max(20).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSession();
  if (!user || user.role !== "admin") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }
  const { name, active, password, specialty, roomNumber } = parsed.data;
  const hashed = password ? await hashPassword(password) : undefined;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { name, active, password: hashed } });

      // A new password or a disabled account signs the user out everywhere.
      if (hashed || active === false) {
        await tx.session.deleteMany({ where: { userId: id } });
      }

      if (specialty !== undefined || roomNumber !== undefined) {
        await tx.doctorProfile.updateMany({
          where: { userId: id },
          data: { specialty, roomNumber },
        });
      }

      return tx.user.findUniqueOrThrow({
        where: { id },
        include: { doctorProfile: true },
      });
    });
    return NextResponse.json({ user: updated });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    throw e;
  }
}
