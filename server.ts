import 'dotenv/config';
import http from 'http';
import express from 'express';
import path from 'path';
import bcrypt from 'bcryptjs';
import { createServer as createViteServer } from 'vite';
import { createTicketId, db, initializeDatabase } from './server/db.ts';
import { attachLiveVoiceServer } from './server/liveVoice.ts';
import { handleChatStream } from './server/chatbot.ts';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  signAuthToken,
  verifyFirebaseIdToken,
  type AuthenticatedRequest,
  type AuthUser,
} from './server/auth.ts';

const VALID_CATEGORIES = ['Technical', 'Cultural', 'Sports', 'Workshops'] as const;
type EventCategory = (typeof VALID_CATEGORIES)[number];

const DEFAULT_CATEGORY_IMAGES: Record<EventCategory, string> = {
  Technical: '/src/assets/images/event_technical_hackathon_1795341629493.jpg',
  Cultural: '/src/assets/images/event_cultural_night_1795341628433.jpg',
  Sports: '/src/assets/images/event_sports_tournament_1795341628220.jpg',
  Workshops: '/src/assets/images/event_design_workshop_1795341659072.jpg',
};

interface EventRow {
  id: number;
  title: string;
  description: string;
  category: EventCategory;
  date: string;
  time: string;
  venue: string;
  organizer: string;
  capacity: number;
  image_url: string;
  created_by: number | null;
  created_at: string;
  updated_at: string;
  registered_count: number;
  is_registered: number;
}

function formatEventRow(row: EventRow) {
  const registeredCount = Number(row.registered_count || 0);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    date: row.date,
    time: row.time,
    venue: row.venue,
    organizer: row.organizer,
    capacity: row.capacity,
    registered_count: registeredCount,
    seats_left: Math.max(0, row.capacity - registeredCount),
    image_url: row.image_url || DEFAULT_CATEGORY_IMAGES[row.category],
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    is_registered: Boolean(row.is_registered),
  };
}

function validateEventPayload(body: Record<string, unknown>) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const category = typeof body.category === 'string' ? body.category.trim() : '';
  const date = typeof body.date === 'string' ? body.date.trim() : '';
  const time = typeof body.time === 'string' ? body.time.trim() : '';
  const venue = typeof body.venue === 'string' ? body.venue.trim() : '';
  const organizer = typeof body.organizer === 'string' ? body.organizer.trim() : '';
  const capacity = Number(body.capacity);
  const rawImage = typeof body.image_url === 'string' ? body.image_url.trim() : '';

  if (title.length < 3 || title.length > 120) {
    return { error: 'Event title must be between 3 and 120 characters.' };
  }
  if (description.length < 15 || description.length > 2500) {
    return { error: 'Description must be between 15 and 2500 characters.' };
  }
  if (!VALID_CATEGORIES.includes(category as EventCategory)) {
    return { error: 'Category must be Technical, Cultural, Sports, or Workshops.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: 'Date must be in YYYY-MM-DD format.' };
  }
  if (time.length < 3 || time.length > 40) {
    return { error: 'Please enter a valid event time (e.g., 10:00 AM).' };
  }
  if (venue.length < 2 || venue.length > 140) {
    return { error: 'Venue must be between 2 and 140 characters.' };
  }
  if (organizer.length < 2 || organizer.length > 120) {
    return { error: 'Organizer name must be between 2 and 120 characters.' };
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 5000) {
    return { error: 'Capacity must be a whole number between 1 and 5000.' };
  }

  const typedCategory = category as EventCategory;
  const image_url = rawImage || DEFAULT_CATEGORY_IMAGES[typedCategory];

  return {
    data: {
      title,
      description,
      category: typedCategory,
      date,
      time,
      venue,
      organizer,
      capacity,
      image_url,
    },
  };
}

async function startServer() {
  // 1. Initialize SQLite tables and initial seed records
  initializeDatabase();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // =========================================================================
  // AUTHENTICATION ROUTES
  // =========================================================================

  /**
   * POST /api/auth/signup
   * Registers a new student or organizer/admin account and returns a JWT.
   */
  app.post('/api/auth/signup', (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    // Public sign-up always creates student accounts; admin access is strictly reserved
    const role = 'student';
    const department = typeof req.body?.department === 'string' ? req.body.department.trim().slice(0, 80) : '';
    const year = typeof req.body?.year === 'string' ? req.body.year.trim().slice(0, 40) : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid college email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists. Please log in.' });
      return;
    }

    const passwordHash = bcrypt.hashSync(password, 10);
    const result = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, department, year)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(name, email, passwordHash, role, department, year);

    const user = db
      .prepare('SELECT id, name, email, role, department, year, created_at FROM users WHERE id = ?')
      .get(result.lastInsertRowid) as AuthUser;

    const token = signAuthToken(user);
    res.status(201).json({ token, user });
  });

  /**
   * POST /api/auth/login
   * Authenticates an existing user with email + password and returns a JWT.
   */
  app.post('/api/auth/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db
      .prepare('SELECT id, name, email, password_hash, role, department, year, created_at FROM users WHERE email = ?')
      .get(email) as (AuthUser & { password_hash: string }) | undefined;

    if (!row || !bcrypt.compareSync(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password. Please check your credentials.' });
      return;
    }

    const user: AuthUser = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      department: row.department,
      year: row.year,
      created_at: row.created_at,
    };
    const token = signAuthToken(user);
    res.json({ token, user });
  });

  /**
   * GET /api/auth/me
   * Returns the profile of the currently logged-in user.
   */
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  /**
   * POST /api/auth/firebase-sync
   * Verifies a Firebase Auth ID token from campusplus-77108, syncs the user profile
   * into SQLite (so events, registrations, and voice tools share the same user ID),
   * and returns a session token for backend API calls.
   */
  app.post('/api/auth/firebase-sync', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }

    try {
      const verified = await verifyFirebaseIdToken(idToken);
      const requestedName =
        typeof req.body?.name === 'string' && req.body.name.trim().length >= 2
          ? req.body.name.trim().slice(0, 80)
          : verified.name || verified.email.split('@')[0];
      const requestedRole = 'student';
      const requestedDepartment =
        typeof req.body?.department === 'string' ? req.body.department.trim().slice(0, 80) : '';
      const requestedYear =
        typeof req.body?.year === 'string' ? req.body.year.trim().slice(0, 40) : '';
      const isNewProfile = Boolean(req.body?.isNewProfile);

      const existing = db
        .prepare(
          'SELECT id, name, email, role, department, year, created_at, firebase_uid FROM users WHERE firebase_uid = ? OR email = ?'
        )
        .get(verified.uid, verified.email) as AuthUser | undefined;

      let userId: number;
      if (existing) {
        userId = existing.id;
        // Preserve existing DB role (so an admin email keeps admin role, students stay students)
        db.prepare(
          `UPDATE users
           SET firebase_uid = ?,
               name = CASE WHEN ? != '' THEN ? ELSE name END,
               department = CASE WHEN ? != '' THEN ? ELSE department END,
               year = CASE WHEN ? != '' THEN ? ELSE year END
           WHERE id = ?`
        ).run(
          verified.uid,
          requestedName,
          requestedName,
          requestedDepartment,
          requestedDepartment,
          requestedYear,
          requestedYear,
          userId
        );
      } else {
        // Placeholder bcrypt hash because authentication is handled by Firebase Auth
        const placeholderHash = bcrypt.hashSync(`firebase:${verified.uid}:${Date.now()}`, 8);
        const inserted = db
          .prepare(
            `INSERT INTO users (name, email, password_hash, role, department, year, firebase_uid)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            requestedName,
            verified.email,
            placeholderHash,
            requestedRole,
            requestedDepartment,
            requestedYear,
            verified.uid
          );
        userId = Number(inserted.lastInsertRowid);
      }

      const user = db
        .prepare(
          'SELECT id, name, email, role, department, year, created_at, firebase_uid FROM users WHERE id = ?'
        )
        .get(userId) as AuthUser;

      const token = signAuthToken(user);
      res.json({ token, user });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify Firebase session.',
      });
    }
  });

  /**
   * PUT /api/auth/profile
   * Updates the logged-in user's display name, department, and academic year.
   */
  app.put('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const department =
      typeof req.body?.department === 'string' ? req.body.department.trim().slice(0, 80) : '';
    const year = typeof req.body?.year === 'string' ? req.body.year.trim().slice(0, 40) : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
      return;
    }

    db.prepare('UPDATE users SET name = ?, department = ?, year = ? WHERE id = ?').run(
      name,
      department,
      year,
      req.user!.id
    );

    const updatedUser = db
      .prepare(
        'SELECT id, name, email, role, department, year, created_at, firebase_uid FROM users WHERE id = ?'
      )
      .get(req.user!.id) as AuthUser;

    res.json({ user: updatedUser });
  });

  // =========================================================================
  // EVENTS ROUTES (Public Browse + Admin CRUD)
  // =========================================================================

  /**
   * GET /api/events
   * Lists events with optional search, category, and date filtering.
   * Dynamically computes registered_count and seats_left from the registrations table.
   */
  app.get('/api/events', optionalAuth, (req: AuthenticatedRequest, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const date = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const dateRange = typeof req.query.dateRange === 'string' ? req.query.dateRange.trim() : '';
    const currentUserId = req.user?.id ?? -1;

    const conditions: string[] = [];
    const params: (string | number)[] = [currentUserId];

    if (search) {
      conditions.push('(e.title LIKE ? OR e.description LIKE ? OR e.venue LIKE ? OR e.organizer LIKE ?)');
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern);
    }

    if (category && category !== 'All') {
      conditions.push('e.category = ?');
      params.push(category);
    }

    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      conditions.push('e.date = ?');
      params.push(date);
    } else if (dateRange === 'week' || dateRange === 'month') {
      const today = new Date();
      const end = new Date();
      end.setDate(today.getDate() + (dateRange === 'week' ? 7 : 30));
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      conditions.push('e.date >= ? AND e.date <= ?');
      params.push(fmt(today), fmt(end));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `
        SELECT
          e.*,
          COUNT(r.id) AS registered_count,
          MAX(CASE WHEN r.user_id = ? THEN 1 ELSE 0 END) AS is_registered
        FROM events e
        LEFT JOIN registrations r ON r.event_id = e.id
        ${whereClause}
        GROUP BY e.id
        ORDER BY e.date ASC, e.time ASC
      `
      )
      .all(...params) as EventRow[];

    res.json({ events: rows.map(formatEventRow) });
  });

  /**
   * GET /api/events/:id
   * Returns complete details for a single event.
   */
  app.get('/api/events/:id', optionalAuth, (req: AuthenticatedRequest, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const currentUserId = req.user?.id ?? -1;
    const row = db
      .prepare(
        `
        SELECT
          e.*,
          COUNT(r.id) AS registered_count,
          MAX(CASE WHEN r.user_id = ? THEN 1 ELSE 0 END) AS is_registered
        FROM events e
        LEFT JOIN registrations r ON r.event_id = e.id
        WHERE e.id = ?
        GROUP BY e.id
      `
      )
      .get(currentUserId, eventId) as EventRow | undefined;

    if (!row) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }

    res.json({ event: formatEventRow(row) });
  });

  /**
   * POST /api/events (Admin only)
   * Creates a new college event.
   */
  app.post('/api/events', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const validated = validateEventPayload(req.body || {});
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const { title, description, category, date, time, venue, organizer, capacity, image_url } = validated.data;
    const result = db
      .prepare(
        `
        INSERT INTO events (title, description, category, date, time, venue, organizer, capacity, image_url, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(title, description, category, date, time, venue, organizer, capacity, image_url, req.user!.id);

    const created = db
      .prepare(
        `
        SELECT e.*, 0 AS registered_count, 0 AS is_registered
        FROM events e WHERE e.id = ?
      `
      )
      .get(result.lastInsertRowid) as EventRow;

    res.status(201).json({ event: formatEventRow(created) });
  });

  /**
   * PUT /api/events/:id (Admin only)
   * Updates an existing event while ensuring capacity never drops below current registrations.
   */
  app.put('/api/events/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM events WHERE id = ?').get(eventId);
    if (!existing) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }

    const validated = validateEventPayload(req.body || {});
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const currentRegistrations = (
      db.prepare('SELECT COUNT(*) AS count FROM registrations WHERE event_id = ?').get(eventId) as { count: number }
    ).count;

    if (validated.data.capacity < currentRegistrations) {
      res.status(400).json({
        error: `Capacity cannot be less than the ${currentRegistrations} students already registered.`,
      });
      return;
    }

    const { title, description, category, date, time, venue, organizer, capacity, image_url } = validated.data;
    db.prepare(
      `
      UPDATE events
      SET title = ?, description = ?, category = ?, date = ?, time = ?, venue = ?,
          organizer = ?, capacity = ?, image_url = ?, updated_at = datetime('now')
      WHERE id = ?
    `
    ).run(title, description, category, date, time, venue, organizer, capacity, image_url, eventId);

    const updated = db
      .prepare(
        `
        SELECT
          e.*,
          COUNT(r.id) AS registered_count,
          MAX(CASE WHEN r.user_id = ? THEN 1 ELSE 0 END) AS is_registered
        FROM events e
        LEFT JOIN registrations r ON r.event_id = e.id
        WHERE e.id = ?
        GROUP BY e.id
      `
      )
      .get(req.user!.id, eventId) as EventRow;

    res.json({ event: formatEventRow(updated) });
  });

  /**
   * DELETE /api/events/:id (Admin only)
   * Deletes an event and automatically cascades removal of its registrations.
   */
  app.delete('/api/events/:id', requireAuth, requireAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const result = db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }

    res.json({ message: 'Event deleted successfully.' });
  });

  // =========================================================================
  // REGISTRATIONS & DASHBOARD ROUTES
  // =========================================================================

  /**
   * POST /api/events/:id/register
   * Atomically registers the logged-in user inside a SQLite transaction:
   * - Prevents duplicate registrations (409)
   * - Prevents overbooking when capacity is reached (400)
   */
  app.post('/api/events/:id/register', requireAuth, (req: AuthenticatedRequest, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const userId = req.user!.id;

    const registerTransaction = db.transaction(() => {
      const event = db.prepare('SELECT id, title, capacity FROM events WHERE id = ?').get(eventId) as
        | { id: number; title: string; capacity: number }
        | undefined;

      if (!event) {
        return { status: 404, error: 'Event not found.' };
      }

      const duplicate = db
        .prepare('SELECT id FROM registrations WHERE event_id = ? AND user_id = ?')
        .get(eventId, userId);

      if (duplicate) {
        return { status: 409, error: 'You are already registered for this event.' };
      }

      const countRow = db
        .prepare('SELECT COUNT(*) AS count FROM registrations WHERE event_id = ?')
        .get(eventId) as { count: number };

      if (countRow.count >= event.capacity) {
        return { status: 400, error: 'Sorry, all seats for this event are currently full.' };
      }

      db.prepare('INSERT INTO registrations (event_id, user_id) VALUES (?, ?)').run(eventId, userId);

      // Generate a unique, unguessable UUID ticket persisted in SQLite
      const ticketId = createTicketId();
      db.prepare(
        `INSERT INTO tickets (id, event_id, student_id, status) VALUES (?, ?, ?, 'valid')`
      ).run(ticketId, eventId, userId);

      const newCount = countRow.count + 1;
      return {
        status: 201,
        message: `Successfully registered for ${event.title}. Your QR ticket is ready in your dashboard.`,
        registered_count: newCount,
        seats_left: Math.max(0, event.capacity - newCount),
        ticket_id: ticketId,
      };
    });

    const outcome = registerTransaction();
    if ('error' in outcome) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    res.status(201).json(outcome);
  });

  /**
   * DELETE /api/events/:id/register
   * Cancels the logged-in user's registration and marks their active ticket as 'cancelled'.
   */
  app.delete('/api/events/:id/register', requireAuth, (req: AuthenticatedRequest, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const cancelTx = db.transaction(() => {
      const checkedInTicket = db
        .prepare(
          `SELECT id FROM tickets WHERE event_id = ? AND student_id = ? AND status = 'checked_in' LIMIT 1`
        )
        .get(eventId, req.user!.id);

      if (checkedInTicket) {
        return {
          status: 400,
          error: 'You have already checked in to this event, so the registration cannot be cancelled.',
        };
      }

      const result = db
        .prepare('DELETE FROM registrations WHERE event_id = ? AND user_id = ?')
        .run(eventId, req.user!.id);

      if (result.changes === 0) {
        return { status: 404, error: 'Registration not found for this event.' };
      }

      db.prepare(
        `UPDATE tickets SET status = 'cancelled' WHERE event_id = ? AND student_id = ? AND status = 'valid'`
      ).run(eventId, req.user!.id);

      const event = db.prepare('SELECT capacity FROM events WHERE id = ?').get(eventId) as
        | { capacity: number }
        | undefined;
      const countRow = db
        .prepare('SELECT COUNT(*) AS count FROM registrations WHERE event_id = ?')
        .get(eventId) as { count: number };

      return {
        status: 200,
        message: 'Your registration and QR ticket have been cancelled.',
        registered_count: countRow.count,
        seats_left: event ? Math.max(0, event.capacity - countRow.count) : 0,
      };
    });

    const outcome = cancelTx();
    if ('error' in outcome) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    res.json(outcome);
  });

  /**
   * GET /api/registrations/me
   * Returns all events registered by the current user for the Student Dashboard.
   */
  app.get('/api/registrations/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `
        SELECT
          r.id AS registration_id,
          r.registered_at,
          e.id AS event_id,
          e.title,
          e.description,
          e.category,
          e.date,
          e.time,
          e.venue,
          e.organizer,
          e.capacity,
          e.image_url,
          (SELECT COUNT(*) FROM registrations r2 WHERE r2.event_id = e.id) AS registered_count
        FROM registrations r
        JOIN events e ON e.id = r.event_id
        WHERE r.user_id = ?
        ORDER BY e.date ASC, e.time ASC
      `
      )
      .all(req.user!.id) as Array<{
      registration_id: number;
      registered_at: string;
      event_id: number;
      title: string;
      description: string;
      category: EventCategory;
      date: string;
      time: string;
      venue: string;
      organizer: string;
      capacity: number;
      image_url: string;
      registered_count: number;
    }>;

    const registrations = rows.map((row) => ({
      ...row,
      seats_left: Math.max(0, row.capacity - row.registered_count),
      image_url: row.image_url || DEFAULT_CATEGORY_IMAGES[row.category],
    }));

    res.json({ registrations });
  });

  /**
   * GET /api/tickets/me
   * Returns all persistent QR tickets (valid, checked_in, cancelled) for the logged-in student.
   */
  app.get('/api/tickets/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `
        SELECT
          t.id,
          t.event_id,
          t.student_id,
          t.status,
          t.created_at,
          t.checked_in_at,
          t.checked_in_by,
          u.name AS student_name,
          u.email AS student_email,
          scanner.name AS checked_in_by_name,
          e.title AS event_title,
          e.category AS event_category,
          e.date AS event_date,
          e.time AS event_time,
          e.venue AS event_venue,
          e.organizer AS event_organizer
        FROM tickets t
        JOIN events e ON e.id = t.event_id
        JOIN users u ON u.id = t.student_id
        LEFT JOIN users scanner ON scanner.id = t.checked_in_by
        WHERE t.student_id = ?
        ORDER BY
          CASE t.status WHEN 'cancelled' THEN 1 ELSE 0 END ASC,
          e.date ASC,
          t.created_at DESC
      `
      )
      .all(req.user!.id) as Array<{
      id: string;
      event_id: number;
      student_id: number;
      status: 'valid' | 'checked_in' | 'cancelled';
      created_at: string;
      checked_in_at: string | null;
      checked_in_by: number | null;
      student_name: string;
      student_email: string;
      checked_in_by_name: string | null;
      event_title: string;
      event_category: EventCategory;
      event_date: string;
      event_time: string;
      event_venue: string;
      event_organizer: string;
    }>;

    const tickets = rows.map((row) => ({
      id: row.id,
      eventId: row.event_id,
      studentId: row.student_id,
      studentName: row.student_name,
      studentEmail: row.student_email,
      status: row.status,
      createdAt: row.created_at,
      checkedInAt: row.checked_in_at,
      checkedInBy: row.checked_in_by,
      checkedInByName: row.checked_in_by_name,
      eventTitle: row.event_title,
      eventCategory: row.event_category,
      eventDate: row.event_date,
      eventTime: row.event_time,
      eventVenue: row.event_venue,
      eventOrganizer: row.event_organizer,
    }));

    res.json({ tickets });
  });

  /**
   * GET /api/events/:id/registrations (Admin only)
   * Returns the roster of students registered for a specific event.
   */
  app.get('/api/events/:id/registrations', requireAuth, requireAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const event = db.prepare('SELECT id, title, date, venue, capacity FROM events WHERE id = ?').get(eventId);
    if (!event) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }

    const attendees = db
      .prepare(
        `
        SELECT
          r.id AS registration_id,
          r.registered_at,
          u.id AS user_id,
          u.name,
          u.email,
          u.department,
          u.year
        FROM registrations r
        JOIN users u ON u.id = r.user_id
        WHERE r.event_id = ?
        ORDER BY r.registered_at DESC
      `
      )
      .all(eventId);

    res.json({ event, attendees });
  });

  /**
   * POST /api/admin/login
   * Strict Admin Portal authentication endpoint.
   * Only accounts with role === 'admin' are permitted to sign in here.
   */
  app.post('/api/admin/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Admin email and password are required.' });
      return;
    }

    const row = db
      .prepare(
        'SELECT id, name, email, password_hash, role, department, year, created_at, firebase_uid FROM users WHERE email = ?'
      )
      .get(email) as (AuthUser & { password_hash: string }) | undefined;

    if (!row || !bcrypt.compareSync(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid admin email or password.' });
      return;
    }

    if (row.role !== 'admin') {
      res.status(403).json({
        error: 'Access denied. Only authorized administrator accounts can sign in to the Admin Portal.',
      });
      return;
    }

    const user: AuthUser = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      department: row.department,
      year: row.year,
      created_at: row.created_at,
      firebase_uid: row.firebase_uid,
    };

    const token = signAuthToken(user);
    res.json({ token, user });
  });

  /**
   * GET /api/admin/stats (Admin only)
   * Returns aggregate metrics including recent 24-hour registrations, new users, and seat utilization.
   */
  app.get('/api/admin/stats', requireAuth, requireAdmin, (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const totalEvents = (db.prepare('SELECT COUNT(*) AS count FROM events').get() as { count: number }).count;
    const upcomingEvents = (
      db.prepare('SELECT COUNT(*) AS count FROM events WHERE date >= ?').get(today) as { count: number }
    ).count;
    const totalRegistrations = (
      db.prepare('SELECT COUNT(*) AS count FROM registrations').get() as { count: number }
    ).count;
    const totalStudents = (
      db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'student'").get() as { count: number }
    ).count;
    const newRegistrations24h = (
      db
        .prepare("SELECT COUNT(*) AS count FROM registrations WHERE registered_at >= datetime('now', '-1 day')")
        .get() as { count: number }
    ).count;
    const newUsers24h = (
      db
        .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'student' AND created_at >= datetime('now', '-1 day')")
        .get() as { count: number }
    ).count;
    const totalCapacity = (
      db.prepare('SELECT COALESCE(SUM(capacity), 0) AS total FROM events').get() as { total: number }
    ).total;

    const categoryBreakdown = db
      .prepare(
        `
        SELECT
          e.category,
          COUNT(DISTINCT e.id) AS event_count,
          COUNT(r.id) AS registration_count,
          COALESCE(SUM(DISTINCT_CAP.capacity), 0) AS total_capacity
        FROM events e
        LEFT JOIN registrations r ON r.event_id = e.id
        LEFT JOIN (
          SELECT id, capacity FROM events
        ) DISTINCT_CAP ON DISTINCT_CAP.id = e.id
        GROUP BY e.category
      `
      )
      .all() as Array<{
      category: EventCategory;
      event_count: number;
      registration_count: number;
      total_capacity: number;
    }>;

    // Fix total_capacity per category accurately (avoiding fan-out from LEFT JOIN registrations)
    const categoryCapacityRows = db
      .prepare('SELECT category, COALESCE(SUM(capacity), 0) AS total_capacity FROM events GROUP BY category')
      .all() as Array<{ category: EventCategory; total_capacity: number }>;
    const capacityByCategory = new Map(categoryCapacityRows.map((c) => [c.category, Number(c.total_capacity || 0)]));
    const enrichedCategoryBreakdown = categoryBreakdown.map((item) => ({
      category: item.category,
      event_count: Number(item.event_count || 0),
      registration_count: Number(item.registration_count || 0),
      total_capacity: capacityByCategory.get(item.category) ?? 0,
    }));

    // Monthly breakdown over the last 12 months (registrations + new student sign-ups)
    const regMonthlyRows = db
      .prepare(
        `
        SELECT strftime('%Y-%m', registered_at) AS month, COUNT(*) AS count
        FROM registrations
        GROUP BY month
      `
      )
      .all() as Array<{ month: string; count: number }>;

    const userMonthlyRows = db
      .prepare(
        `
        SELECT strftime('%Y-%m', created_at) AS month, COUNT(*) AS count
        FROM users
        WHERE role = 'student'
        GROUP BY month
      `
      )
      .all() as Array<{ month: string; count: number }>;

    const regByMonth = new Map(regMonthlyRows.map((r) => [r.month, Number(r.count || 0)]));
    const signupsByMonth = new Map(userMonthlyRows.map((u) => [u.month, Number(u.count || 0)]));

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const monthlyBreakdown: Array<{
      month: string;
      label: string;
      shortLabel: string;
      registrations: number;
      signups: number;
    }> = [];

    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const y = d.getUTCFullYear();
      const mIndex = d.getUTCMonth();
      const key = `${y}-${String(mIndex + 1).padStart(2, '0')}`;
      monthlyBreakdown.push({
        month: key,
        label: `${monthNames[mIndex]} ${y}`,
        shortLabel: monthNames[mIndex],
        registrations: regByMonth.get(key) ?? 0,
        signups: signupsByMonth.get(key) ?? 0,
      });
    }

    // Event popularity ranked by registration volume
    const popularityRows = db
      .prepare(
        `
        SELECT
          e.id AS event_id,
          e.title,
          e.category,
          e.capacity,
          COUNT(r.id) AS registrations
        FROM events e
        LEFT JOIN registrations r ON r.event_id = e.id
        GROUP BY e.id
        ORDER BY registrations DESC, e.date ASC
      `
      )
      .all() as Array<{
      event_id: number;
      title: string;
      category: EventCategory;
      capacity: number;
      registrations: number;
    }>;

    const eventPopularity = popularityRows.map((row) => {
      const registrations = Number(row.registrations || 0);
      const capacity = Number(row.capacity || 0);
      const fillRate = capacity > 0 ? Math.min(100, Math.round((registrations / capacity) * 100)) : 0;
      return {
        event_id: row.event_id,
        title: row.title,
        category: row.category,
        registrations,
        capacity,
        fill_rate: fillRate,
      };
    });

    res.json({
      totalEvents,
      upcomingEvents,
      totalRegistrations,
      totalStudents,
      newRegistrations24h,
      newUsers24h,
      totalCapacity,
      categoryBreakdown: enrichedCategoryBreakdown,
      monthlyBreakdown,
      eventPopularity,
    });
  });

  /**
   * GET /api/admin/registrations (Admin only)
   * Returns complete registration records across all events, ordered newest first,
   * with optional filtering by eventId, category, or search term.
   */
  app.get('/api/admin/registrations', requireAuth, requireAdmin, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const eventId = Number(req.query.eventId || 0);

    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (Number.isInteger(eventId) && eventId > 0) {
      conditions.push('e.id = ?');
      params.push(eventId);
    }
    if (category && category !== 'All') {
      conditions.push('e.category = ?');
      params.push(category);
    }
    if (search) {
      conditions.push(
        '(u.name LIKE ? OR u.email LIKE ? OR u.department LIKE ? OR e.title LIKE ? OR e.venue LIKE ?)'
      );
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const registrations = db
      .prepare(
        `
        SELECT
          r.id AS registration_id,
          r.registered_at,
          e.id AS event_id,
          e.title AS event_title,
          e.category AS event_category,
          e.date AS event_date,
          e.time AS event_time,
          e.venue AS event_venue,
          e.capacity AS event_capacity,
          u.id AS user_id,
          u.name AS student_name,
          u.email AS student_email,
          u.department AS student_department,
          u.year AS student_year
        FROM registrations r
        JOIN events e ON e.id = r.event_id
        JOIN users u ON u.id = r.user_id
        ${whereClause}
        ORDER BY r.registered_at DESC, r.id DESC
      `
      )
      .all(...params);

    res.json({ registrations });
  });

  /**
   * DELETE /api/admin/registrations/:id (Admin only)
   * Allows an administrator to remove a specific student registration and cancel its active ticket.
   */
  app.delete('/api/admin/registrations/:id', requireAuth, requireAdmin, (req, res) => {
    const registrationId = Number(req.params.id);
    if (!Number.isInteger(registrationId) || registrationId <= 0) {
      res.status(400).json({ error: 'Invalid registration ID.' });
      return;
    }

    const removeTx = db.transaction(() => {
      const reg = db
        .prepare('SELECT id, event_id, user_id FROM registrations WHERE id = ?')
        .get(registrationId) as { id: number; event_id: number; user_id: number } | undefined;

      if (!reg) return false;

      db.prepare('DELETE FROM registrations WHERE id = ?').run(registrationId);
      db.prepare(
        `UPDATE tickets SET status = 'cancelled' WHERE event_id = ? AND student_id = ? AND status IN ('valid', 'checked_in')`
      ).run(reg.event_id, reg.user_id);

      return true;
    });

    if (!removeTx()) {
      res.status(404).json({ error: 'Registration record not found.' });
      return;
    }

    res.json({ message: 'Registration removed and ticket cancelled.' });
  });

  /**
   * POST /api/admin/checkin (Admin / Organizer only)
   * Atomically validates and checks in a QR ticket ID for a selected event.
   * Uses a serialized SQLite transaction + conditional UPDATE (WHERE status = 'valid')
   * to prevent duplicate check-ins even if two scans occur simultaneously.
   */
  app.post('/api/admin/checkin', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const eventId = Number(req.body?.eventId);
    const rawTicketId = typeof req.body?.ticketId === 'string' ? req.body.ticketId.trim() : '';

    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Please select a valid event before scanning.' });
      return;
    }
    if (!rawTicketId) {
      res.status(400).json({ error: 'Ticket ID is required.' });
      return;
    }

    const selectedEvent = db
      .prepare('SELECT id, title FROM events WHERE id = ?')
      .get(eventId) as { id: number; title: string } | undefined;

    if (!selectedEvent) {
      res.status(404).json({ error: 'Selected event not found.' });
      return;
    }

    const scannerUserId = req.user!.id;
    const scannerUserName = req.user!.name;

    const queryTicket = db.prepare(`
      SELECT
        t.id,
        t.event_id,
        t.student_id,
        t.status,
        t.created_at,
        t.checked_in_at,
        t.checked_in_by,
        u.name AS student_name,
        u.email AS student_email,
        u.department AS student_department,
        u.year AS student_year,
        e.title AS event_title,
        scanner.name AS checked_in_by_name
      FROM tickets t
      JOIN users u ON u.id = t.student_id
      JOIN events e ON e.id = t.event_id
      LEFT JOIN users scanner ON scanner.id = t.checked_in_by
      WHERE t.id = ?
    `);

    const atomicCheckIn = db.transaction(() => {
      const ticket = queryTicket.get(rawTicketId) as
        | {
            id: string;
            event_id: number;
            student_id: number;
            status: 'valid' | 'checked_in' | 'cancelled';
            created_at: string;
            checked_in_at: string | null;
            checked_in_by: number | null;
            student_name: string;
            student_email: string;
            student_department: string;
            student_year: string;
            event_title: string;
            checked_in_by_name: string | null;
          }
        | undefined;

      if (!ticket) {
        return {
          outcome: 'invalid' as const,
          message: 'Invalid ticket',
          detail: 'No matching ticket ID was found in CampusPulse.',
          ticketId: rawTicketId,
        };
      }

      if (ticket.event_id !== eventId) {
        return {
          outcome: 'wrong_event' as const,
          message: 'Ticket is for a different event',
          detail: `This ticket belongs to "${ticket.event_title}" (${ticket.student_name}).`,
          ticketId: ticket.id,
          studentName: ticket.student_name,
          studentEmail: ticket.student_email,
          ticketEventTitle: ticket.event_title,
        };
      }

      if (ticket.status === 'cancelled') {
        return {
          outcome: 'cancelled' as const,
          message: 'Cancelled ticket',
          detail: `${ticket.student_name}'s registration for this event was cancelled.`,
          ticketId: ticket.id,
          studentName: ticket.student_name,
          studentEmail: ticket.student_email,
        };
      }

      if (ticket.status === 'checked_in') {
        return {
          outcome: 'already_checked_in' as const,
          message: 'Already checked in',
          detail: `${ticket.student_name} was already checked in.`,
          ticketId: ticket.id,
          studentName: ticket.student_name,
          studentEmail: ticket.student_email,
          checkedInAt: ticket.checked_in_at,
          checkedInByName: ticket.checked_in_by_name,
        };
      }

      // Atomic compare-and-swap guard: only succeeds if status is still 'valid'
      const updateResult = db
        .prepare(
          `
          UPDATE tickets
          SET status = 'checked_in',
              checked_in_at = datetime('now'),
              checked_in_by = ?
          WHERE id = ? AND event_id = ? AND status = 'valid'
        `
        )
        .run(scannerUserId, ticket.id, eventId);

      const refreshed = queryTicket.get(ticket.id) as {
        id: string;
        student_name: string;
        student_email: string;
        checked_in_at: string | null;
        checked_in_by_name: string | null;
      };

      if (updateResult.changes === 0) {
        return {
          outcome: 'already_checked_in' as const,
          message: 'Already checked in',
          detail: `${refreshed.student_name} was just checked in by another scan.`,
          ticketId: refreshed.id,
          studentName: refreshed.student_name,
          studentEmail: refreshed.student_email,
          checkedInAt: refreshed.checked_in_at,
          checkedInByName: refreshed.checked_in_by_name,
        };
      }

      return {
        outcome: 'checked_in' as const,
        message: 'Checked in',
        detail: `${refreshed.student_name} is verified for ${selectedEvent.title}.`,
        ticketId: refreshed.id,
        studentName: refreshed.student_name,
        studentEmail: refreshed.student_email,
        checkedInAt: refreshed.checked_in_at,
        checkedInByName: refreshed.checked_in_by_name || scannerUserName,
      };
    });

    const result = atomicCheckIn();
    res.json(result);
  });

  /**
   * GET /api/admin/events/:id/attendance (Admin / Organizer only)
   * Returns live attendance counter, recent check-ins, and searchable ticket roster for an event.
   */
  app.get('/api/admin/events/:id/attendance', requireAuth, requireAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'Invalid event ID.' });
      return;
    }

    const event = db
      .prepare('SELECT id, title, category, date, time, venue, capacity FROM events WHERE id = ?')
      .get(eventId) as
      | {
          id: number;
          title: string;
          category: EventCategory;
          date: string;
          time: string;
          venue: string;
          capacity: number;
        }
      | undefined;

    if (!event) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }

    const rows = db
      .prepare(
        `
        SELECT
          t.id AS ticket_id,
          t.event_id,
          t.student_id,
          t.status,
          t.created_at,
          t.checked_in_at,
          t.checked_in_by,
          u.name AS student_name,
          u.email AS student_email,
          u.department AS student_department,
          u.year AS student_year,
          scanner.name AS checked_in_by_name
        FROM tickets t
        JOIN users u ON u.id = t.student_id
        LEFT JOIN users scanner ON scanner.id = t.checked_in_by
        WHERE t.event_id = ?
        ORDER BY
          CASE t.status WHEN 'checked_in' THEN 0 WHEN 'valid' THEN 1 ELSE 2 END ASC,
          t.checked_in_at DESC,
          u.name ASC
      `
      )
      .all(eventId) as Array<{
      ticket_id: string;
      event_id: number;
      student_id: number;
      status: 'valid' | 'checked_in' | 'cancelled';
      created_at: string;
      checked_in_at: string | null;
      checked_in_by: number | null;
      student_name: string;
      student_email: string;
      student_department: string;
      student_year: string;
      checked_in_by_name: string | null;
    }>;

    const attendees = rows.map((row) => ({
      ticketId: row.ticket_id,
      eventId: row.event_id,
      studentId: row.student_id,
      studentName: row.student_name,
      studentEmail: row.student_email,
      department: row.student_department,
      year: row.student_year,
      status: row.status,
      createdAt: row.created_at,
      checkedInAt: row.checked_in_at,
      checkedInBy: row.checked_in_by,
      checkedInByName: row.checked_in_by_name,
    }));

    const checkedInList = attendees
      .filter((a) => a.status === 'checked_in')
      .sort((a, b) => (b.checkedInAt || '').localeCompare(a.checkedInAt || ''));

    const registeredCount = attendees.filter((a) => a.status !== 'cancelled').length;
    const checkedInCount = checkedInList.length;
    const cancelledCount = attendees.filter((a) => a.status === 'cancelled').length;
    const checkInRate =
      registeredCount > 0 ? Math.round((checkedInCount / registeredCount) * 100) : 0;

    res.json({
      event,
      summary: {
        checkedInCount,
        registeredCount,
        cancelledCount,
        checkInRate,
      },
      recentCheckIns: checkedInList.slice(0, 12),
      attendees,
    });
  });

  /**
   * GET /api/admin/users (Admin only)
   * Returns all registered users (students & admins) ordered newest first with registration counts.
   */
  app.get('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const params: string[] = [];
    let whereClause = '';

    if (search) {
      whereClause = 'WHERE (u.name LIKE ? OR u.email LIKE ? OR u.department LIKE ?)';
      const pat = `%${search}%`;
      params.push(pat, pat, pat);
    }

    const users = db
      .prepare(
        `
        SELECT
          u.id,
          u.name,
          u.email,
          u.role,
          u.department,
          u.year,
          u.created_at,
          u.firebase_uid,
          COUNT(r.id) AS registration_count
        FROM users u
        LEFT JOIN registrations r ON r.user_id = u.id
        ${whereClause}
        GROUP BY u.id
        ORDER BY u.created_at DESC, u.id DESC
      `
      )
      .all(...params);

    res.json({ users });
  });

  // =========================================================================
  // GEMINI MULTI-TURN CHATBOT ROUTE
  // =========================================================================
  app.post('/api/chat/stream', optionalAuth, (req, res) => {
    void handleChatStream(req, res);
  });

  // =========================================================================
  // VITE DEV MIDDLEWARE / PRODUCTION STATIC ASSETS
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  const httpServer = http.createServer(app);
  attachLiveVoiceServer(httpServer);

  httpServer.on('error', (err) => {
    console.error('CampusPulse HTTP server error:', err);
    process.exit(1);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusPulse server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CampusPulse server:', err);
  process.exit(1);
});
