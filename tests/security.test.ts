// Runs the real app against a throwaway local Postgres with made-up patients.
// Never reads .env: every connection setting is set below.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { normalizePhone } from "../src/lib/phone";
import { sendSms } from "../src/lib/sms";

const PASSWORD = "test-password-only";
const today = () => new Date().toISOString().split("T")[0];

let pg: EmbeddedPostgres;
let pgDir: string;
let prisma: PrismaClient;
let server: ChildProcess;
let base: string;
let env: NodeJS.ProcessEnv;
let serverLog = "";
let smsFile: string;
let doctorA: string;
let doctorB: string;
let nextIp = 1;
let nextNumber = 500;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

/** Each call comes from a new address unless one is given, so IP limits do not interfere. */
function api(path: string, init: { method?: string; body?: unknown; cookie?: string; ip?: string } = {}) {
  return fetch(base + path, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": init.ip ?? `10.0.0.${nextIp++}`,
      ...(init.cookie ? { cookie: init.cookie } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

async function login(email: string, password = PASSWORD) {
  const res = await api("/api/auth/login", { body: { email, password } });
  assert.equal(res.status, 200);
  return res.headers.get("set-cookie")!.split(";")[0];
}

const addPatient = (data: Record<string, unknown> = {}) =>
  prisma.queueEntry.create({
    data: {
      queueNumber: nextNumber++,
      patientName: "Zulaikha Testpatient",
      patientPhone: "+60123450000",
      notes: "private-note",
      date: today(),
      ...data,
    },
  });

/** Every SMS the app has sent, as recorded by fake-twilio.mjs. */
const sentSms = (): { To: string; Body: string }[] =>
  existsSync(smsFile)
    ? readFileSync(smsFile, "utf8").trim().split("\n").map((line) => JSON.parse(line))
    : [];

/** Runs `fn` and returns how many SMS the app sent meanwhile. */
async function countSms(fn: () => Promise<unknown>) {
  const start = sentSms().length;
  await fn();
  return sentSms().length - start;
}

/** Fills a rate limit, as if `count` requests had already been made. */
const setHits = (key: string, count: number) => {
  const data = { count, resetAt: new Date(Date.now() + 60_000) };
  return prisma.rateLimitHit.upsert({ where: { key }, create: { key, ...data }, update: data });
};

before(async () => {
  const [dbPort, appPort] = [await freePort(), await freePort()];
  pgDir = mkdtempSync(join(tmpdir(), "clinic-queue-test-"));
  smsFile = join(pgDir, "sms.jsonl");
  pg = new EmbeddedPostgres({
    databaseDir: join(pgDir, "db"),
    port: dbPort,
    user: "test",
    password: "test",
    persistent: true, // we delete the folder in after(), with retries for Windows
    onLog: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("clinic");

  const url = `postgresql://test:test@127.0.0.1:${dbPort}/clinic`;
  env = {
    ...process.env,
    DATABASE_URL: url,
    DIRECT_URL: url,
    TWILIO_ACCOUNT_SID: "fake",
    TWILIO_AUTH_TOKEN: "fake",
    TWILIO_PHONE_NUMBER: "+60100000000",
    NEXT_TELEMETRY_DISABLED: "1",
  };
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env });

  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const password = await bcrypt.hash(PASSWORD, 4);
  const addUser = (name: string, role: string) =>
    prisma.user.create({
      data: {
        name,
        email: `${name}@staff.test`,
        password,
        role,
        ...(role === "doctor" ? { doctorProfile: { create: { roomNumber: "1" } } } : {}),
      },
      include: { doctorProfile: true },
    });
  await addUser("admin", "admin");
  await addUser("reception", "reception");
  doctorA = (await addUser("doctor-a", "doctor")).doctorProfile!.id;
  doctorB = (await addUser("doctor-b", "doctor")).doctorProfile!.id;

  base = `http://127.0.0.1:${appPort}`;
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(appPort)], {
    env: {
      ...env,
      NODE_ENV: "development",
      FAKE_SMS_FILE: smsFile,
      NODE_OPTIONS: `--import=${pathToFileURL(resolve("tests/fake-twilio.mjs"))}`,
    },
    detached: process.platform !== "win32",
  });
  server.stdout!.on("data", (d) => (serverLog += d));
  server.stderr!.on("data", (d) => (serverLog += d));
  for (let i = 0; ; i++) {
    const ok = await fetch(`${base}/api/auth/me`).then((r) => r.ok, () => false);
    if (ok) break;
    if (i > 120) throw new Error(`App did not start:\n${serverLog}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}, { timeout: 120_000 });

after(async () => {
  if (server?.pid) {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"]);
    } else {
      process.kill(-server.pid);
    }
  }
  await prisma?.$disconnect();
  await pg?.stop();
  if (pgDir) rmSync(pgDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

test("signed out: doctors and display give out no private data", async () => {
  await addPatient({ status: "called", calledAt: new Date(), assignedToId: doctorA });

  const doctors = await (await api("/api/doctors")).text();
  const display = await (await api("/api/display")).text();
  assert.match(doctors, /doctor-a/);
  assert.match(display, /doctor-a/);
  for (const body of [doctors, display]) {
    assert.doesNotMatch(
      body,
      /password|email|@staff\.test|\$2[aby]\$|patientPhone|patientName|notes|private-note|Zulaikha|\+6012/
    );
  }
  assert.deepEqual(Object.keys(JSON.parse(display).called[0]).sort(), ["assignedTo", "queueNumber", "status"]);
});

test("signed out: staff endpoints refuse", async () => {
  const entry = await addPatient();
  assert.equal((await api("/api/queue/list")).status, 401);
  assert.equal((await api("/api/queue/next", { method: "POST" })).status, 401);
  assert.equal((await api(`/api/queue/${entry.id}`, { method: "PATCH", body: {} })).status, 401);
  assert.equal((await api("/api/admin/users")).status, 401);
});

test("staff responses contain no password hash", async () => {
  const admin = await login("admin@staff.test");
  const doctor = await login("doctor-a@staff.test");
  const entry = await addPatient({ assignedToId: doctorA });
  const created = await api("/api/admin/users", {
    cookie: admin,
    body: { name: "new", email: "new@staff.test", password: PASSWORD, role: "reception" },
  });
  const createdBody = await created.text();
  const bodies = [
    createdBody,
    await (await api("/api/admin/users", { cookie: admin })).text(),
    await (await api(`/api/admin/users/${JSON.parse(createdBody).user.id}`, {
      method: "PATCH", cookie: admin, body: { name: "renamed" },
    })).text(),
    await (await api("/api/queue/list", { cookie: doctor })).text(),
    await (await api(`/api/queue/${entry.id}`, { method: "PATCH", cookie: doctor, body: { notes: "x" } })).text(),
    await (await api("/api/queue/next", { method: "POST", cookie: doctor })).text(),
  ];
  for (const body of bodies) {
    assert.doesNotMatch(body, /"error"/);
    assert.doesNotMatch(body, /"password"|\$2[aby]\$/);
  }
  for (const body of bodies.slice(3)) assert.doesNotMatch(body, /@staff\.test/);
});

test("a doctor cannot reach another doctor's patient", async () => {
  const cookie = await login("doctor-a@staff.test");
  for (const assignedToId of [doctorB, null]) {
    const entry = await addPatient({ assignedToId });
    const sms = await countSms(async () => {
      for (const body of [{ status: "called" }, { notes: "changed" }, { assignedToId: doctorA }, { sendNotification: true }]) {
        const res = await api(`/api/queue/${entry.id}`, { method: "PATCH", cookie, body });
        assert.equal(res.status, 404);
        assert.doesNotMatch(await res.text(), /Zulaikha/);
      }
    });
    assert.equal(sms, 0);
    assert.deepEqual(await prisma.queueEntry.findUnique({ where: { id: entry.id } }), entry);
  }
});

test("a doctor can update their own patient but not reassign them", async () => {
  const cookie = await login("doctor-a@staff.test");
  const entry = await addPatient({ assignedToId: doctorA });
  const patch = (body: unknown) => api(`/api/queue/${entry.id}`, { method: "PATCH", cookie, body });
  assert.equal((await patch({ status: "in_progress" })).status, 200);
  assert.equal((await patch({ assignedToId: doctorB })).status, 403);
  const saved = await prisma.queueEntry.findUniqueOrThrow({ where: { id: entry.id } });
  assert.equal(saved.status, "in_progress");
  assert.equal(saved.assignedToId, doctorA);
});

test("a doctor without a profile sees and changes nobody", async () => {
  await prisma.user.create({
    data: { name: "np", email: "np@staff.test", password: await bcrypt.hash(PASSWORD, 4), role: "doctor" },
  });
  const cookie = await login("np@staff.test");
  const waiting = await addPatient();
  const busy = await addPatient({ status: "in_progress", assignedToId: doctorB });
  assert.deepEqual(await (await api("/api/queue/list", { cookie })).json(), { entries: [] });
  assert.equal((await api("/api/queue/next", { method: "POST", cookie })).status, 403);
  assert.equal((await api(`/api/queue/${waiting.id}`, { method: "PATCH", cookie, body: { status: "done" } })).status, 404);
  for (const e of [waiting, busy]) {
    assert.equal((await prisma.queueEntry.findUniqueOrThrow({ where: { id: e.id } })).status, e.status);
  }
});

test("queue updates reject unknown values and fields", async () => {
  const cookie = await login("reception@staff.test");
  const entry = await addPatient();
  for (const body of [
    { status: "hacked" },
    { notes: "x".repeat(1001) },
    { sendNotification: "yes" },
    { patientName: "someone else" },
    { assignedToId: "no-such-doctor" },
  ]) {
    assert.equal((await api(`/api/queue/${entry.id}`, { method: "PATCH", cookie, body })).status, 400);
  }
  assert.equal((await api(`/api/queue/${entry.id}`, { method: "PATCH", cookie, body: { assignedToId: doctorB } })).status, 200);
});

test("repeat notifications inside the cooldown send one SMS", async () => {
  const cookie = await login("reception@staff.test");
  const entry = await addPatient();
  const notify = () => api(`/api/queue/${entry.id}`, { method: "PATCH", cookie, body: { sendNotification: true } });
  let statuses: number[] = [];
  const sms = await countSms(async () => {
    statuses = (await Promise.all([notify(), notify(), notify()])).map((r) => r.status).sort();
  });
  assert.deepEqual(statuses, [200, 429, 429]);
  assert.equal(sms, 1);
});

test("calling the same patient again inside the cooldown sends one SMS", async () => {
  await prisma.queueEntry.deleteMany({ where: { assignedToId: doctorA } });
  const cookie = await login("doctor-a@staff.test");
  const entry = await addPatient({ assignedToId: doctorA });
  const sms = await countSms(async () => {
    for (let i = 0; i < 3; i++) {
      const res = await (await api("/api/queue/next", { method: "POST", cookie })).json();
      assert.equal(res.entry.id, entry.id);
      await api(`/api/queue/${entry.id}`, { method: "PATCH", cookie, body: { status: "waiting" } });
    }
  });
  assert.equal(sms, 1);
});

test("requests from one address are limited", async () => {
  const ip = "10.9.9.9";
  const attempt = () => api("/api/auth/login", { ip, body: { email: "nobody@staff.test", password: "x" } });
  for (let i = 0; i < 10; i++) assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 429);

  await setHits(`register:${ip}`, 20);
  assert.equal((await api("/api/queue/register", { ip, body: {} })).status, 429);
  await setHits(`lookup:${ip}`, 300);
  assert.equal((await api("/api/queue/lookup", { ip, body: {} })).status, 429);
});

test("reception sees the existing queue number, and is limited too", async () => {
  const cookie = await login("reception@staff.test");
  const phone = "+60123452323";
  const register = () => api("/api/queue/register", { cookie, body: { name: "T", phone } });
  const entry = await addPatient({ patientPhone: phone });
  const res = await register();
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, new RegExp(`#${entry.queueNumber} `));

  // Past the per-number cap staff can still register, without another SMS.
  await prisma.queueEntry.update({ where: { id: entry.id }, data: { status: "done" } });
  for (let i = 0; i < 2; i++) await addPatient({ patientPhone: phone, status: "done" });
  assert.equal(await countSms(async () => assert.equal((await register()).status, 200)), 0);

  const { id } = await prisma.user.findUniqueOrThrow({ where: { email: "reception@staff.test" } });
  await setHits(`register-staff:${id}`, 120);
  assert.equal((await register()).status, 429);
});

test("lookup needs the matching queue number and phone", async () => {
  const entry = await addPatient({ patientPhone: "+60123451111", assignedToId: doctorA });
  const lookup = (queueNumber: unknown, phone: string) =>
    api("/api/queue/lookup", { body: { queueNumber, phone } });

  const wrong = await (await lookup(entry.queueNumber + 1, "+60123451111")).text();
  const unknown = await (await lookup(entry.queueNumber, "+60123452222")).text();
  assert.equal(wrong, '{"entry":null}');
  assert.equal(unknown, wrong);

  const right = await (await lookup(String(entry.queueNumber), "012-345 1111")).json();
  assert.deepEqual(Object.keys(right.entry).sort(), ["aheadCount", "queueNumber", "status"]);
  assert.equal((await api("/api/queue/lookup")).status, 405);
});

test("lookup stops answering after repeated wrong queue numbers", async () => {
  const entry = await addPatient({ patientPhone: "+60123453333" });
  const lookup = async (queueNumber: number) =>
    (await api("/api/queue/lookup", { body: { queueNumber, phone: "+60123453333" } })).json();
  // Correct lookups do not use up the limit.
  for (let i = 0; i < 12; i++) assert.ok((await lookup(entry.queueNumber)).entry);
  await Promise.all(Array.from({ length: 10 }, (_, i) => lookup(i + 1)));
  assert.deepEqual(await lookup(entry.queueNumber), { entry: null });
});

test("one number written differently is one registration", async () => {
  const register = (phone: string) => api("/api/queue/register", { body: { name: "Testpatient", phone } });
  const first = await register("012-345 4444");
  assert.equal(first.status, 200);
  const { queueNumber } = await first.json();
  for (const phone of ["+60123454444", "60 12 345 4444", "0123454444", "+60 (0)12-3454444"]) {
    const res = await register(phone);
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.deepEqual(Object.keys(body), ["error"]);
    assert.ok(!body.error.includes(String(queueNumber)));
  }
  const saved = await prisma.queueEntry.findMany({ where: { patientPhone: "+60123454444" } });
  assert.equal(saved.length, 1);
});

test("parallel registrations for one number create one entry", async () => {
  const results = await Promise.all(
    Array.from({ length: 5 }, () => api("/api/queue/register", { body: { name: "T", phone: "0123455555" } }))
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409, 409]);
});

test("registration rejects foreign, premium and malformed input", async () => {
  for (const phone of ["+14155550123", "+6581234567", "1300881234", "+601300881234", "not-a-phone"]) {
    assert.equal((await api("/api/queue/register", { body: { name: "T", phone } })).status, 400, phone);
  }
  assert.equal((await api("/api/queue/register", { body: { name: "  ", phone: "0123456666" } })).status, 400);
  assert.equal(
    (await api("/api/queue/register", { body: { name: "T", phone: "0123456666", doctorId: "nope" } })).status,
    400
  );
});

test("public SMS is capped per number and per day", async () => {
  const phone = "+60123457777";
  const register = (p: string) => api("/api/queue/register", { body: { name: "T", phone: p } });
  for (let i = 0; i < 3; i++) await addPatient({ patientPhone: phone, status: "done" });
  assert.equal(await countSms(async () => assert.equal((await register(phone)).status, 409)), 0);

  const key = `public-sms:${today()}`;
  await setHits(key, 200);
  const sms = await countSms(async () => assert.equal((await register("+60123458888")).status, 200));
  assert.equal(sms, 0);
  await prisma.rateLimitHit.delete({ where: { key } });
  assert.equal(await countSms(() => register("+60123459999")), 1);
});

test("a password reset ends the old session", async () => {
  const admin = await login("admin@staff.test");
  const old = await login("doctor-b@staff.test");
  assert.equal((await api("/api/queue/list", { cookie: old })).status, 200);
  const { id } = await prisma.user.findUniqueOrThrow({ where: { email: "doctor-b@staff.test" } });
  const res = await api(`/api/admin/users/${id}`, { method: "PATCH", cookie: admin, body: { password: "another-test-password" } });
  assert.equal(res.status, 200);
  assert.equal((await api("/api/queue/list", { cookie: old })).status, 401);
  await login("doctor-b@staff.test", "another-test-password");
});

test("seed refuses production and remote databases, and prints no fixed password", async () => {
  const seed = (extra: Record<string, string>) =>
    spawnSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
      env: { ...env, ...extra } as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
  const users = await prisma.user.count();

  const production = seed({ NODE_ENV: "production" });
  assert.notEqual(production.status, 0);
  assert.match(production.stderr, /production/);
  const remote = seed({ DIRECT_URL: "postgresql://u:p@db.example.invalid:5432/x" });
  assert.notEqual(remote.status, 0);
  assert.match(remote.stderr, /not local/);
  assert.equal(await prisma.user.count(), users);

  const ok = seed({ SEED_ADMIN_PASSWORD: "chosen-for-this-test" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.doesNotMatch(ok.stdout, /admin123|reception123|doctor123|chosen-for-this-test/);
  await login("admin@clinic.com", "chosen-for-this-test");
});

test("phone numbers normalise to E.164", () => {
  assert.equal(normalizePhone("011-1234 5678"), "+601112345678");
  assert.equal(normalizePhone("0060123456789"), "+60123456789");
  assert.equal(normalizePhone("03-8888 1234"), "+60388881234");
  assert.equal(normalizePhone("0112345678"), null);
  assert.equal(normalizePhone(""), null);
});

test("without Twilio, the log line holds no number or message", async (t) => {
  for (const key of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER"]) delete process.env[key];
  const log = t.mock.method(console, "log", () => {});
  await sendSms({ to: "+60123450000", message: "private text" });
  assert.equal(log.mock.callCount(), 1);
  assert.doesNotMatch(String(log.mock.calls[0].arguments), /6012345|private/);
});

// Keep the next two last: they check everything sent and logged above.
test("SMS text holds a queue number and nothing a visitor typed", () => {
  const all = sentSms();
  for (const text of ["registered", "being called", "Reminder"]) {
    assert.ok(all.some((sms) => sms.Body.includes(text)), text);
  }
  for (const { Body } of all) {
    assert.match(Body, /#\d{3}/);
    assert.doesNotMatch(Body, /Zulaikha|Testpatient/);
  }
});

test("server logs hold no patient data", () => {
  assert.ok(serverLog.includes("/api/queue/register"));
  assert.doesNotMatch(serverLog, /Zulaikha|Testpatient|\+?6012345|012-?345/);
});
