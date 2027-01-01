import { prisma } from "./prisma";

const SMS_COOLDOWN_MS = 60 * 1000;

/**
 * Reserves the right to text this patient now. Returns false if they were
 * texted within the cooldown. One conditional update, so parallel requests
 * cannot both succeed.
 */
export async function claimSmsSlot(entryId: string): Promise<boolean> {
  const now = Date.now();
  const claim = await prisma.queueEntry.updateMany({
    where: {
      id: entryId,
      OR: [{ notifiedAt: null }, { notifiedAt: { lt: new Date(now - SMS_COOLDOWN_MS) } }],
    },
    data: { notifiedAt: new Date(now) },
  });
  return claim.count === 1;
}
