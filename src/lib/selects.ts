import type { Prisma } from "@prisma/client";

/** Doctor fields that are safe to show to anyone. */
export const publicDoctorSelect = {
  id: true,
  specialty: true,
  roomNumber: true,
  user: { select: { name: true } },
} satisfies Prisma.DoctorProfileSelect;

/** Display board fields. This endpoint is public: never add patient details here. */
export const displayEntrySelect = {
  queueNumber: true,
  status: true,
  assignedTo: { select: { roomNumber: true, user: { select: { name: true } } } },
} satisfies Prisma.QueueEntrySelect;

/** Queue entry fields for signed-in staff. */
export const staffEntrySelect = {
  id: true,
  queueNumber: true,
  patientName: true,
  patientPhone: true,
  status: true,
  notes: true,
  notifiedAt: true,
  calledAt: true,
  assignedTo: { select: { id: true, roomNumber: true, user: { select: { name: true } } } },
} satisfies Prisma.QueueEntrySelect;
