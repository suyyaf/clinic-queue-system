import type { Prisma } from "@prisma/client";

export async function getNextQueueNumber(
  tx: Prisma.TransactionClient,
  date: string
): Promise<number> {
  const counter = await tx.dailyCounter.upsert({
    where: { date },
    update: { counter: { increment: 1 } },
    create: { date, counter: 1 },
  });
  return counter.counter;
}
