import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

export function createTicketId(): string {
  return randomUUID();
}

/**
 * SQLite database initialization for CampusPulse.
 * Uses better-sqlite3 for fast, synchronous, zero-configuration relational persistence.
 * On Vercel Serverless Functions (where the project root is read-only), stores the
 * SQLite database in os.tmpdir() (/tmp/campus_events.db) unless DATABASE_PATH is set.
 */
const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : process.env.VERCEL
    ? path.join(os.tmpdir(), 'campus_events.db')
    : path.resolve(process.cwd(), 'campus_events.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);

// Enforce foreign key constraints and improve concurrent read/write reliability
db.pragma('foreign_keys = ON');
try {
  db.pragma('journal_mode = WAL');
} catch {
  // Fallback to default journal mode on filesystems without WAL mmap support
}

let dbInitialized = false;

/**
 * Create relational tables if they do not already exist:
 * 1. users         — Students and Admin/Organizers
 * 2. events        — College events across 4 categories
 * 3. registrations — Join table linking users and events with a UNIQUE(event_id, user_id) guard
 */
export function initializeDatabase(): void {
  if (dbInitialized) {
    return;
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student', 'admin')) DEFAULT 'student',
      department TEXT NOT NULL DEFAULT '',
      year TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Technical', 'Cultural', 'Sports', 'Workshops')),
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      venue TEXT NOT NULL,
      organizer TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK(capacity >= 1),
      image_url TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      registered_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(event_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('valid', 'checked_in', 'cancelled')) DEFAULT 'valid',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      checked_in_at TEXT,
      checked_in_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);
    CREATE INDEX IF NOT EXISTS idx_events_category ON events(category);
    CREATE INDEX IF NOT EXISTS idx_registrations_event ON registrations(event_id);
    CREATE INDEX IF NOT EXISTS idx_registrations_user ON registrations(user_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_event ON tickets(event_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_student ON tickets(student_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
  `);

  // Safe migration: add firebase_uid column if upgrading an existing local SQLite DB
  const columns = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!columns.some((col) => col.name === 'firebase_uid')) {
    db.exec('ALTER TABLE users ADD COLUMN firebase_uid TEXT');
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_firebase_uid ON users(firebase_uid) WHERE firebase_uid IS NOT NULL');

  seedInitialData();
  ensurePrimaryAdminAccount();
  ensureAnalyticsSeedHistory();
  ensureTicketsForRegistrations();
  dbInitialized = true;
}

/**
 * Guarantees every active registration in SQLite has a corresponding persistent UUID ticket.
 * Runs idempotently on startup so previously seeded or existing registrations get QR tickets.
 */
function ensureTicketsForRegistrations(): void {
  const missing = db
    .prepare(
      `
      SELECT r.event_id, r.user_id, r.registered_at
      FROM registrations r
      WHERE NOT EXISTS (
        SELECT 1
        FROM tickets t
        WHERE t.event_id = r.event_id
          AND t.student_id = r.user_id
          AND t.status IN ('valid', 'checked_in')
      )
    `
    )
    .all() as Array<{ event_id: number; user_id: number; registered_at: string }>;

  if (missing.length === 0) return;

  const insertTicket = db.prepare(`
    INSERT INTO tickets (id, event_id, student_id, status, created_at)
    VALUES (?, ?, ?, 'valid', ?)
  `);

  const backfillTx = db.transaction(() => {
    for (const row of missing) {
      insertTicket.run(createTicketId(), row.event_id, row.user_id, row.registered_at);
    }
  });

  backfillTx();
}

/**
 * Helper to generate an SQLite UTC datetime string offset by whole months and days in the past.
 */
function pastSqliteTimestamp(monthsAgo: number, dayOfMonth: number): string {
  const now = new Date();
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, Math.min(dayOfMonth, 25), 14, 30, 0));
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(target.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d} 14:30:00`;
}

/**
 * Ensures there is realistic multi-month registration & sign-up history in SQLite
 * so the Admin Dashboard's monthly trend charts render meaningful progression right away.
 * Runs idempotently once if existing registrations all fall inside a single calendar month.
 */
function ensureAnalyticsSeedHistory(): void {
  const distinctMonths = (
    db
      .prepare("SELECT COUNT(DISTINCT strftime('%Y-%m', registered_at)) AS count FROM registrations")
      .get() as { count: number }
  ).count;

  if (distinctMonths >= 3) {
    return;
  }

  const events = db
    .prepare('SELECT id, title, capacity FROM events ORDER BY id ASC')
    .all() as Array<{ id: number; title: string; capacity: number }>;

  if (events.length === 0) {
    return;
  }

  // Only target events with comfortable headroom (skip small-capacity test workshop where capacity <= 6)
  const eligibleEvents = events.filter((ev) => ev.capacity > 6);
  if (eligibleEvents.length === 0) {
    return;
  }

  const cohortHash = bcrypt.hashSync('student123', 8);
  const historicalStudents = [
    { name: 'Rohan Deshmukh', email: 'rohan.deshmukh@college.edu', dept: 'Computer Science', year: '3rd Year', monthsAgo: 5, day: 8 },
    { name: 'Sofia Alvarez', email: 'sofia.alvarez@college.edu', dept: 'Data Science', year: '2nd Year', monthsAgo: 5, day: 19 },
    { name: 'Karan Malhotra', email: 'karan.malhotra@college.edu', dept: 'Electronics', year: '4th Year', monthsAgo: 4, day: 6 },
    { name: 'Hannah Brooks', email: 'hannah.brooks@college.edu', dept: 'Design & Media', year: '2nd Year', monthsAgo: 4, day: 15 },
    { name: 'Devika Iyer', email: 'devika.iyer@college.edu', dept: 'Computer Science', year: '3rd Year', monthsAgo: 4, day: 22 },
    { name: 'Noah Kim', email: 'noah.kim@college.edu', dept: 'Mechanical Engineering', year: '1st Year', monthsAgo: 3, day: 5 },
    { name: 'Ananya Verma', email: 'ananya.verma@college.edu', dept: 'Information Technology', year: '3rd Year', monthsAgo: 3, day: 14 },
    { name: 'Lucas Bennett', email: 'lucas.bennett@college.edu', dept: 'Civil Engineering', year: '2nd Year', monthsAgo: 3, day: 21 },
    { name: 'Meera Krishnan', email: 'meera.krishnan@college.edu', dept: 'Biotechnology', year: '4th Year', monthsAgo: 2, day: 4 },
    { name: 'Ethan Wright', email: 'ethan.wright@college.edu', dept: 'Computer Science', year: '2nd Year', monthsAgo: 2, day: 11 },
    { name: 'Zara Siddiqui', email: 'zara.siddiqui@college.edu', dept: 'Architecture', year: '3rd Year', monthsAgo: 2, day: 18 },
    { name: 'Vikram Singh', email: 'vikram.singh@college.edu', dept: 'Electrical Engineering', year: '1st Year', monthsAgo: 2, day: 24 },
    { name: 'Chloe Martin', email: 'chloe.martin@college.edu', dept: 'Business Analytics', year: '3rd Year', monthsAgo: 1, day: 3 },
    { name: 'Aditya Kulkarni', email: 'aditya.kulkarni@college.edu', dept: 'Computer Science', year: '4th Year', monthsAgo: 1, day: 9 },
    { name: 'Nisha Kapoor', email: 'nisha.kapoor@college.edu', dept: 'Mathematics', year: '2nd Year', monthsAgo: 1, day: 16 },
    { name: 'Daniel Okafor', email: 'daniel.okafor@college.edu', dept: 'Mechanical Engineering', year: '3rd Year', monthsAgo: 1, day: 20 },
    { name: 'Ishaan Chatterjee', email: 'ishaan.chatterjee@college.edu', dept: 'Data Science', year: '1st Year', monthsAgo: 1, day: 25 },
  ];

  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (name, email, password_hash, role, department, year, created_at)
    VALUES (?, ?, ?, 'student', ?, ?, ?)
  `);
  const findUser = db.prepare('SELECT id FROM users WHERE email = ?');
  const insertReg = db.prepare(`
    INSERT OR IGNORE INTO registrations (event_id, user_id, registered_at)
    VALUES (?, ?, ?)
  `);

  const seedHistoryTx = db.transaction(() => {
    historicalStudents.forEach((student, idx) => {
      const signupTs = pastSqliteTimestamp(student.monthsAgo, student.day);
      insertUser.run(student.name, student.email, cohortHash, student.dept, student.year, signupTs);
      const userRow = findUser.get(student.email) as { id: number } | undefined;
      if (!userRow) return;

      // Register each historical student for 1 to 3 eligible events with varied timestamps
      const primaryEvent = eligibleEvents[idx % eligibleEvents.length];
      insertReg.run(primaryEvent.id, userRow.id, pastSqliteTimestamp(student.monthsAgo, student.day + 1));

      if (idx % 2 === 0 && eligibleEvents.length > 1) {
        const secondaryEvent = eligibleEvents[(idx + 1) % eligibleEvents.length];
        const secondMonth = Math.max(0, student.monthsAgo - (idx % 3 === 0 ? 1 : 0));
        insertReg.run(secondaryEvent.id, userRow.id, pastSqliteTimestamp(secondMonth, Math.min(student.day + 3, 25)));
      }

      if (idx % 3 === 0 && eligibleEvents.length > 2) {
        // Extra registrations concentrated on the top flagship events to show clear popularity spread
        const flagshipEvent = eligibleEvents[idx % 2 === 0 ? 0 : 1];
        insertReg.run(flagshipEvent.id, userRow.id, pastSqliteTimestamp(Math.max(1, student.monthsAgo - 1), 12));
      }
    });
  });

  seedHistoryTx();
}

/**
 * Guarantees the designated CampusPulse administrator account exists with admin privileges.
 */
function ensurePrimaryAdminAccount(): void {
  const adminEmail = 'harshvardhanjoshi909@gmail.com';
  const adminPasswordHash = bcrypt.hashSync('830564', 8);

  const existing = db
    .prepare('SELECT id, role FROM users WHERE email = ?')
    .get(adminEmail) as { id: number; role: string } | undefined;

  if (!existing) {
    db.prepare(
      `INSERT INTO users (name, email, password_hash, role, department, year)
       VALUES (?, ?, ?, 'admin', ?, ?)`
    ).run('Harshvardhan Joshi', adminEmail, adminPasswordHash, 'Campus Administration', 'Admin');
  } else {
    db.prepare(
      `UPDATE users SET role = 'admin', password_hash = ? WHERE id = ?`
    ).run(adminPasswordHash, existing.id);
  }
}

/**
 * Helper to generate YYYY-MM-DD strings offset from today so seeded
 * events always appear as upcoming events with working student reminders.
 */
function offsetDate(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Seeds demo accounts, realistic college events, and sample registrations
 * ONLY on first startup when the users table is empty.
 */
function seedInitialData(): void {
  const userCount = (db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }).count;
  if (userCount > 0) {
    return;
  }

  const adminHash = bcrypt.hashSync('admin123', 8);
  const studentHash = bcrypt.hashSync('student123', 8);

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, department, year)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const adminId = Number(
    insertUser.run('Dr. Kavita Rao', 'admin@college.edu', adminHash, 'admin', 'Student Affairs Office', 'Faculty').lastInsertRowid
  );
  const demoStudentId = Number(
    insertUser.run('Aarav Mehta', 'student@college.edu', studentHash, 'student', 'Computer Science', '2nd Year').lastInsertRowid
  );
  const student2Id = Number(
    insertUser.run('Maya Patel', 'maya.patel@college.edu', studentHash, 'student', 'Electrical Engineering', '3rd Year').lastInsertRowid
  );
  const student3Id = Number(
    insertUser.run('Liam Chen', 'liam.chen@college.edu', studentHash, 'student', 'Mechanical Engineering', '2nd Year').lastInsertRowid
  );
  const student4Id = Number(
    insertUser.run('Priya Nair', 'priya.nair@college.edu', studentHash, 'student', 'Information Technology', '4th Year').lastInsertRowid
  );

  const IMG_TECH = '/src/assets/images/event_technical_hackathon_1795341629493.jpg';
  const IMG_CULTURAL = '/src/assets/images/event_cultural_night_1795341628433.jpg';
  const IMG_SPORTS = '/src/assets/images/event_sports_tournament_1795341628220.jpg';
  const IMG_WORKSHOP = '/src/assets/images/event_design_workshop_1795341659072.jpg';

  const insertEvent = db.prepare(`
    INSERT INTO events (title, description, category, date, time, venue, organizer, capacity, image_url, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const sampleEvents = [
    {
      title: 'HackCampus 24-Hour Buildathon',
      description:
        'Form a team of up to four students and build a working software or hardware prototype in 24 hours. Industry mentors from local engineering teams will host office hours throughout the night, followed by live demos and prize judging in the Innovation Hall atrium. Laptops, power strips, and snacks are provided.',
      category: 'Technical',
      date: offsetDate(3),
      time: '09:00 AM',
      venue: 'Innovation Hall, Block B',
      organizer: 'ACM Student Chapter',
      capacity: 60,
      image_url: IMG_TECH,
    },
    {
      title: 'Autumn Acoustic & Cultural Night',
      description:
        'An evening showcase featuring live acoustic ensembles, classical and contemporary dance troupes, spoken word poetry, and theatre skits from twelve campus student societies. Doors open 30 minutes prior to curtain; seating is first-come within registered passes.',
      category: 'Cultural',
      date: offsetDate(5),
      time: '06:30 PM',
      venue: 'Main Auditorium',
      organizer: 'Campus Cultural Council',
      capacity: 150,
      image_url: IMG_CULTURAL,
    },
    {
      title: 'Hands-On UI/UX & Product Prototyping Studio',
      description:
        'Learn practical user research, rapid wireframing, and component-driven design systems in this interactive afternoon studio. Bring your laptop and a problem statement—every participant leaves with a clickable web prototype and feedback from senior design fellows.',
      category: 'Workshops',
      date: offsetDate(6),
      time: '02:00 PM',
      venue: 'Design Lab 204, Arts Wing',
      organizer: 'Product Design Collective',
      capacity: 4, // Small capacity so users can easily test seat-limit & full-event validation!
      image_url: IMG_WORKSHOP,
    },
    {
      title: 'Inter-Department 3v3 Basketball Championship',
      description:
        'Fast-paced knockout basketball tournament open to all undergraduate and postgraduate departments. Individual registrations are grouped with department rosters at check-in. Certified referees, digital scoreboards, and hydration stations will be on court all afternoon.',
      category: 'Sports',
      date: offsetDate(9),
      time: '04:00 PM',
      venue: 'North Campus Outdoor Courts',
      organizer: 'Department of Physical Education',
      capacity: 48,
      image_url: IMG_SPORTS,
    },
    {
      title: 'Embedded Robotics & Autonomous Rover Lab',
      description:
        'Dive into microcontroller programming, ultrasonic sensor fusion, and PID motor control using real rover kits. Designed for 1st- and 2nd-year engineering students looking for practical hardware experience beyond classroom lectures.',
      category: 'Workshops',
      date: offsetDate(12),
      time: '10:30 AM',
      venue: 'Robotics & Mechatronics Lab 108',
      organizer: 'IEEE Robotics Club',
      capacity: 30,
      image_url: IMG_WORKSHOP,
    },
    {
      title: 'Cloud Architecture & Open-Source Symposium',
      description:
        'Technical talks and live code walkthroughs covering Linux containers, REST API security, and contributing your first pull request to open-source projects. Includes a Q&A panel with alumni software engineers.',
      category: 'Technical',
      date: offsetDate(16),
      time: '11:00 AM',
      venue: 'Lecture Theatre 3, Science Block',
      organizer: 'Open Source Society',
      capacity: 90,
      image_url: IMG_TECH,
    },
    {
      title: 'Annual Track & Relay Athletics Meet',
      description:
        'Compete in 100m sprints, 4x400m mixed department relays, and long jump qualifiers on the synthetic university track. Spectators welcome; athletes must register in advance to receive lane assignments and timing chips.',
      category: 'Sports',
      date: offsetDate(20),
      time: '07:30 AM',
      venue: 'University Athletics Stadium',
      organizer: 'Varsity Athletics Board',
      capacity: 80,
      image_url: IMG_SPORTS,
    },
    {
      title: 'Short Film Screening & Photography Exhibition',
      description:
        'A curated gallery walk displaying 40 student documentary photographs followed by a screening of six original 10-minute student films shot on campus. Meet the directors during the post-screening reception.',
      category: 'Cultural',
      date: offsetDate(24),
      time: '05:00 PM',
      venue: 'Student Union Gallery & Screening Room',
      organizer: 'Lens & Frame Film Society',
      capacity: 75,
      image_url: IMG_CULTURAL,
    },
  ];

  const eventIds: number[] = [];
  for (const ev of sampleEvents) {
    const id = Number(
      insertEvent.run(
        ev.title,
        ev.description,
        ev.category,
        ev.date,
        ev.time,
        ev.venue,
        ev.organizer,
        ev.capacity,
        ev.image_url,
        adminId
      ).lastInsertRowid
    );
    eventIds.push(id);
  }

  // Seed realistic initial registrations so Student & Admin dashboards have data right away
  const insertReg = db.prepare(`
    INSERT INTO registrations (event_id, user_id) VALUES (?, ?)
  `);

  // Demo student registered for HackCampus (+3d) and Cultural Night (+5d) -> shows Upcoming Reminders!
  insertReg.run(eventIds[0], demoStudentId);
  insertReg.run(eventIds[1], demoStudentId);

  // Other students registered across events
  insertReg.run(eventIds[0], student2Id);
  insertReg.run(eventIds[0], student3Id);
  insertReg.run(eventIds[0], student4Id);

  insertReg.run(eventIds[1], student2Id);
  insertReg.run(eventIds[1], student4Id);

  // Workshop #3 has capacity 4; 3 seats taken so 1 seat left (easy to test hitting capacity!)
  insertReg.run(eventIds[2], student2Id);
  insertReg.run(eventIds[2], student3Id);
  insertReg.run(eventIds[2], student4Id);

  insertReg.run(eventIds[3], student3Id);
  insertReg.run(eventIds[3], student4Id);
  insertReg.run(eventIds[4], student2Id);
}
