import "dotenv/config";
import { randomBytes } from "crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";

const MIN_PASSWORD_LENGTH = 12;

function getConnectionString() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed: NODE_ENV is production");
  }

  const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");

  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(connectionString).hostname);
  if (!isLocal && process.env.SEED_ALLOW_REMOTE !== "true") {
    throw new Error("Refusing to seed: the database is not local. Set SEED_ALLOW_REMOTE=true if you are sure.");
  }
  return connectionString;
}

function getAdminPassword() {
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) return undefined;
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`SEED_ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  return password;
}

async function main() {
  const connectionString = getConnectionString();
  const accounts = [
    { name: "Admin", email: "admin@clinic.com", role: "admin", password: getAdminPassword() },
    { name: "Reception Staff", email: "reception@clinic.com", role: "reception" },
    {
      name: "Ali Hassan",
      email: "dr.ali@clinic.com",
      role: "doctor",
      doctorProfile: { create: { specialty: "General Practice", roomNumber: "101" } },
    },
    {
      name: "Siti Rahimah",
      email: "dr.siti@clinic.com",
      role: "doctor",
      doctorProfile: { create: { specialty: "Pediatrics", roomNumber: "102" } },
    },
  ];

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    for (const { password: chosen, ...account } of accounts) {
      const existing = await prisma.user.findUnique({ where: { email: account.email } });
      if (existing) {
        console.log(`${account.email}: already exists, left unchanged`);
        continue;
      }
      const password = chosen ?? randomBytes(12).toString("base64url");
      await prisma.user.create({
        data: { ...account, password: await bcrypt.hash(password, 12) },
      });
      console.log(`${account.email}: ${chosen ? "password from SEED_ADMIN_PASSWORD" : password}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
