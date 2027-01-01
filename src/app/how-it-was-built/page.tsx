import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import styles from "./page.module.css";

const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const CODE_URL = "https://github.com/suyyaf/clinic-queue-system";

export const metadata: Metadata = {
  title: "How it was built | Clinic Queue",
  description:
    "Follow one made-up patient through Clinic Queue: what each screen does, how it was built, and the security problems found and fixed.",
};

const STOPS = [
  { href: "#register", label: "Phone" },
  { href: "#reception", label: "Reception" },
  { href: "#doctor", label: "Doctor" },
  { href: "#board", label: "Board" },
];

const TIMELINE = [
  {
    date: "4 Aug 2026",
    text: "First working version, with the queue, staff logins and the display board.",
  },
  {
    date: "5 to 7 Aug 2026",
    text: "Moved to PostgreSQL, redesigned the screens and added the live “now serving” panel.",
  },
  {
    date: "17 Sep 2026",
    text: "Upgraded Next.js for a critical security patch. Added random session tokens, rate limits stored in the database, and the double-click fix.",
  },
  {
    date: "1 Jan 2027",
    text: "Full security review. I found and fixed eight problems, and each one is now covered by tests.",
  },
];

const TEST_NAMES = [
  "a doctor cannot reach another doctor's patient",
  "lookup needs the matching queue number and phone",
  "parallel registrations for one number create one entry",
  "a password reset ends the old session",
  "server logs hold no patient data",
];

// What the public board received for one patient. `leaked` lines are no longer sent.
const SENT_BEFORE = [
  { code: "{" },
  { code: '  "queueNumber": 1,' },
  { code: '  "status": "in_progress",' },
  { code: '  "patientName": "Aina Demo",', leaked: true },
  { code: '  "patientPhone": "+60 11-XXXX XXXX",', leaked: true },
  { code: '  "notes": "Asked for a quiet room",', leaked: true },
  { code: '  "assignedTo": {' },
  { code: '    "user": {' },
  { code: '      "email": "doctor@example.com",', leaked: true },
  { code: '      "password": "(password hash)"', leaked: true },
  { code: "    }" },
  { code: "  }" },
  { code: "}" },
];

const SENT_NOW = `{
  "queueNumber": 1,
  "status": "in_progress",
  "assignedTo": {
    "roomNumber": "101",
    "user": { "name": "Ali Hassan" }
  }
}`;

function StopHeading({ number, children }: { number: number; children: React.ReactNode }) {
  return (
    <h2 className={styles.stop}>
      <span className={styles.tile}>{number}</span>
      <span>{children}</span>
    </h2>
  );
}

function Finding({ title, found, fixed }: { title: string; found: string; fixed: string }) {
  return (
    <div>
      <h3>{title}</h3>
      <dl className={styles.finding}>
        <dt className={styles.found}>Found</dt>
        <dd>{found}</dd>
        <dt className={styles.fixed}>Fixed</dt>
        <dd>{fixed}</dd>
      </dl>
    </div>
  );
}

export default function HowItWasBuiltPage() {
  return (
    <div className={`${styles.page} ${geistMono.variable}`}>
      <header className={`${styles.header} ${styles.onColor}`}>
        <div className={`${styles.wrap} ${styles.hero}`}>
          <div>
            <h1>One patient, four screens</h1>
            <p className={styles.intro}>
              Clinic Queue gives patients a number and helps staff call them in turn. I built it as a
              portfolio demo. Follow one made-up patient through a visit to see what each screen does,
              how I built it, and the security problems I found and fixed along the way.
            </p>
            <div className={styles.buttons}>
              <Link className={`${styles.button} ${styles.solid}`} href="/">Try the app</Link>
              <a className={`${styles.button} ${styles.outline}`} href={CODE_URL}>View the code</a>
            </div>
          </div>
          <div className={styles.heroShot}>
            <Image
              className={styles.shot}
              src="/how-it-was-built/home-phone.webp"
              width={390}
              height={780}
              alt="Clinic Queue home screen on a phone: now serving number 001, four patients waiting, and buttons to get a queue number or check your status."
            />
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <section className={`${styles.wrap} ${styles.hero}`}>
          <div className={styles.patient}>
            <div className={styles.ticket}>
              <span className={styles.ticketNumber}>#002</span>
              <p>
                <strong>Farid Demo</strong>
                <span>Seeing Dr. Siti Rahimah in Room 102</span>
              </p>
            </div>
            <nav aria-label="The four screens">
              <ol className={styles.route}>
                {STOPS.map((stop, i) => (
                  <li key={stop.href}>
                    <a href={stop.href}>
                      <span className={styles.tile}>{i + 1}</span>
                      {stop.label}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
            <p className={styles.jumps}>
              <a href="#built">How I built it</a>
              <a href="#tested">How I tested it</a>
            </p>
          </div>
        </section>

        <section id="register" className={`${styles.wrap} ${styles.register}`}>
          <div className={styles.registerHead}>
            <StopHeading number={1}>Farid takes a number</StopHeading>
            <p className={styles.lead}>
              He types his name and phone number, picks a doctor if he wants one, and gets #002. It
              works the same on his own phone or on a kiosk.
            </p>
            <p className={styles.note}>
              Impatient people tap twice. If the same number is registered several times at once, the
              database keeps a single entry.
            </p>
          </div>
          <Image
            className={`${styles.shot} ${styles.phone} ${styles.registerShot}`}
            src="/how-it-was-built/register-phone.webp"
            width={390}
            height={780}
            alt="Register screen on a phone, with fields for full name, phone number and an optional doctor, and a Get My Queue Number button."
          />
          <div className={styles.registerFindings}>
            <Finding
              title="Registering could be used to spam people"
              found="Anyone could make the clinic send SMS messages again and again."
              fixed="Registration messages are limited per number and per day. Messages sent by staff have a minute between them."
            />
            <Finding
              title="Checking your place gave away your name"
              found="Typing in a phone number was enough to see whose it was."
              fixed="You need the queue number and the phone number together, and no name is shown."
            />
          </div>
        </section>

        <section id="reception" className={`${styles.wrap} ${styles.reception}`}>
          <div className={styles.receptionHead}>
            <StopHeading number={2}>Reception keeps the line moving</StopHeading>
            <p className={styles.lead}>
              The front desk sees everyone. Farid is second on the list, marked as called, with a note
              that his SMS went out. Staff can add a walk-in, change the doctor or mark a no-show. The
              list is kept in PostgreSQL on Supabase.
            </p>
          </div>
          <div className={styles.receptionShots}>
            <Image
              className={`${styles.shot} ${styles.receptionDesktop}`}
              src="/how-it-was-built/reception-desktop.webp"
              width={1280}
              height={800}
              sizes="(max-width: 1200px) 100vw, 1120px"
              alt="Reception screen on a computer: four waiting, two in progress, and a list of patients with Farid Demo, number 002, marked Called."
            />
            <Image
              className={`${styles.shot} ${styles.receptionPhone}`}
              src="/how-it-was-built/reception-phone.webp"
              width={390}
              height={780}
              alt="The same reception queue on a phone, with large Done, No Show and Resend SMS buttons."
            />
          </div>
          <div className={`${styles.pair} ${styles.receptionFindings}`}>
            <Finding
              title="Default passwords were in the README"
              found="The starting staff passwords were written down for anyone to read."
              fixed="They are generated at random, and the setup script refuses to run on production."
            />
            <Finding
              title="A reset left old logins open"
              found="Resetting a password did not end sessions that were already signed in."
              fixed="A reset signs that person out everywhere."
            />
          </div>
        </section>

        <section id="doctor" className={`${styles.wrap} ${styles.doctor}`}>
          <div className={`${styles.doctorPanel} ${styles.onColor}`}>
            <div>
              <StopHeading number={3}>Dr. Siti calls him in</StopHeading>
              <p className={styles.lead}>
                Her screen puts one patient first and one large button under him. Farid is there now.
                When she is ready, she presses Call Next Patient.
              </p>
              <p className={styles.note}>
                Two quick clicks on that button cannot call the same patient twice. I fixed that in
                September.
              </p>
              <h3 className={styles.notFound}>
                Someone else’s patient? <span>“Not found.”</span>
              </h3>
              <p className={styles.note}>
                Dr. Siti’s list holds #002, #004 and #006. Number #001 is with Dr. Ali Hassan, so it is
                not here. Before the review she could still have opened that record. Now the app answers
                as if it does not exist.
              </p>
            </div>
            <Image
              className={`${styles.shot} ${styles.doctorShot}`}
              src="/how-it-was-built/doctor-phone.webp"
              width={390}
              height={780}
              alt="Doctor screen on a phone: now seeing Farid Demo, number 002, with a large Call Next Patient button and two more patients waiting."
            />
          </div>
        </section>

        <section id="board" className={`${styles.board} ${styles.onColor}`}>
          <div className={styles.wrap}>
            <StopHeading number={4}>The waiting room never sees his name</StopHeading>
            <p className={styles.lead}>
              Farid looks up and finds #002 on the right, with his doctor’s name. The large number is
              the patient being served. I put that number on the home screen too, in a live panel, so
              people can check it from their phones.
            </p>
          </div>
          <div className={styles.boardShot}>
            <Image
              src="/how-it-was-built/display.webp"
              width={1280}
              height={720}
              sizes="(max-width: 1280px) 100vw, 1240px"
              alt="Waiting-room board on a dark screen: now serving number 001 with Dr. Ali Hassan in Room 101, and number 002 also called for Dr. Siti Rahimah."
            />
          </div>
          <div className={`${styles.wrap} ${styles.evidence}`}>
            <div className={styles.pair}>
              <h3>The board showed a first name. The data behind it held far more.</h3>
              <p>
                Before the review, the board showed a first name beside the number, doctor and room, but
                it was sent each full patient record. Anyone who looked at what the page received could
                read the rest. Now the name is gone, and the board gets only the four things it needs.
              </p>
            </div>
            <div className={styles.comparison}>
              <figure>
                <figcaption className={styles.before}>Sent before the review</figcaption>
                <pre role="region" tabIndex={0} aria-label="Data sent before the review">
                  <code>
                    {SENT_BEFORE.map(({ code, leaked }) => {
                      if (!leaked) return <span key={code}>{code}</span>;
                      const text = code.trimStart();
                      return (
                        <span key={code} className={styles.leaked}>
                          {code.slice(0, -text.length)}
                          <del>{text}</del>
                        </span>
                      );
                    })}
                  </code>
                </pre>
              </figure>
              <figure>
                <figcaption className={styles.after}>Sent now</figcaption>
                <pre role="region" tabIndex={0} aria-label="Data sent now"><code>{SENT_NOW}</code></pre>
              </figure>
            </div>
            <p className={styles.caption}>
              One patient’s entry, shortened, with illustrative values. Crossed-out lines should never
              have left the server.
            </p>
            <Link className={`${styles.button} ${styles.outline}`} href="/display">See the board</Link>
          </div>
        </section>

        <section id="built" className={`${styles.wrap} ${styles.built}`}>
          <div>
            <h2 className={styles.smaller}>How I built it</h2>
            <p className={styles.note}>
              Next.js 16, React 19 and TypeScript, with PostgreSQL on Supabase, Prisma 7, Tailwind CSS
              4 and Zod. It runs on Vercel.
            </p>
          </div>
          <ol className={styles.timeline}>
            {TIMELINE.map((entry) => (
              <li key={entry.date}>
                <strong>{entry.date}</strong>
                <span>{entry.text}</span>
              </li>
            ))}
          </ol>
        </section>

        <section id="tested" className={`${styles.wrap} ${styles.tested}`}>
          <h2 className={styles.smaller}>
            The security review found two more problems Farid would never have noticed
          </h2>
          <div className={`${styles.pair} ${styles.ruled}`}>
            <Finding
              title="Public pages sent too much"
              found="They carried data that was never shown, including staff password hashes."
              fixed="They send only what the page needs."
            />
            <Finding
              title="Logs held patient details"
              found="Patient names and numbers appeared in the server logs."
              fixed="They no longer do."
            />
          </div>

          <div className={styles.tests}>
            <div className={styles.testsHead}>
              <h2>23 tests check it stays fixed</h2>
              <p className={styles.note}>
                They run against a real, temporary PostgreSQL database, with made-up patients and a fake
                SMS service.
              </p>
            </div>
            <div className={styles.testsList}>
              <h3>Five of them, by name</h3>
              <ul>
                {TEST_NAMES.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
            <div className={styles.testsLimit}>
              <h3>One known limit</h3>
              <p>
                Registering a number twice still shows that it is already in the queue. Closing that
                needs SMS verification, which I left out of a demo on purpose.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className={`${styles.footer} ${styles.onColor}`}>
        <div className={styles.wrap}>
          <div>
            <h2>Now take a number yourself</h2>
            <p className={styles.lead}>
              Register with made-up details, then open the board to see the waiting count go up.
            </p>
          </div>
          <div className={styles.buttons}>
            <Link className={`${styles.button} ${styles.solid}`} href="/">Try the app</Link>
            <Link className={`${styles.button} ${styles.outline}`} href="/display">See the board</Link>
            <a className={`${styles.button} ${styles.outline}`} href={CODE_URL}>View the code</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
