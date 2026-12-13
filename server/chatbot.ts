import type { Request, Response } from 'express';
import { GoogleGenAI, type Content, type GenerateContentResponse } from '@google/genai';
import { db } from './db.ts';
import type { AuthenticatedRequest, AuthUser } from './auth.ts';

export type ChatbotRole = 'guide' | 'planner' | 'organizer';
export type ChatSpeedMode = 'standard' | 'fast';

interface HistoryMessage {
  role: 'user' | 'model';
  text: string;
}

interface CampusEventSnapshot {
  id: number;
  title: string;
  description: string;
  category: string;
  date: string;
  time: string;
  venue: string;
  organizer: string;
  capacity: number;
  registered_count: number;
}

export interface ReferencedEventSummary {
  id: number;
  title: string;
  category: string;
  date: string;
  time: string;
  venue: string;
  seats_left: number;
}

const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_TURNS = 30;
const MAX_RETRIES = 2;

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Please select or configure an API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getModelForMode(mode: ChatSpeedMode): string {
  // gemini-4-hydrogen for general conversational tasks;
  // gemini-3.1-flash-lite for fast, low-latency responses.
  return mode === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
}

function fetchCampusEventsSnapshot(): CampusEventSnapshot[] {
  return db
    .prepare(
      `
      SELECT
        e.id, e.title, e.description, e.category, e.date, e.time, e.venue, e.organizer, e.capacity,
        COUNT(r.id) AS registered_count
      FROM events e
      LEFT JOIN registrations r ON r.event_id = e.id
      GROUP BY e.id
      ORDER BY e.date ASC, e.time ASC
      LIMIT 40
    `
    )
    .all() as CampusEventSnapshot[];
}

function fetchUserRegistrationsSummary(user: AuthUser): string {
  const rows = db
    .prepare(
      `
      SELECT e.id, e.title, e.category, e.date, e.time, e.venue
      FROM registrations r
      JOIN events e ON e.id = r.event_id
      WHERE r.user_id = ?
      ORDER BY e.date ASC, e.time ASC
    `
    )
    .all(user.id) as Array<{
    id: number;
    title: string;
    category: string;
    date: string;
    time: string;
    venue: string;
  }>;

  if (rows.length === 0) {
    return `${user.name} has not registered for any events yet.`;
  }

  return (
    `${user.name}'s current registrations:\n` +
    rows
      .map((r) => `- [ID ${r.id}] ${r.title} (${r.category}) on ${r.date} at ${r.time}, ${r.venue}`)
      .join('\n')
  );
}

function getRolePersonaInstruction(role: ChatbotRole): string {
  switch (role) {
    case 'planner':
      return [
        'ROLE: CampusPulse Schedule Planner.',
        'You specialize in helping students build realistic, conflict-free weekly and monthly event schedules.',
        'Highlight date/time overlaps, flag popular events with limited seats remaining, and organize recommendations chronologically.',
        'Keep responses structured with concise bullet points and clear dates, times, and venues.',
      ].join(' ');
    case 'organizer':
      return [
        'ROLE: CampusPulse Event Organizer Coach.',
        'You advise college club leads, student coordinators, and campus admins on planning successful campus events.',
        'Help draft compelling event descriptions, choose non-overlapping dates and suitable venues based on current campus events, estimate capacities, and suggest promotion and QR check-in best practices.',
        'Keep advice practical, concise, and immediately usable.',
      ].join(' ');
    case 'guide':
    default:
      return [
        'ROLE: CampusPulse Campus Guide.',
        'You are a friendly, knowledgeable campus events assistant helping students discover Technical, Cultural, Sports, and Workshops events.',
        'Answer questions about dates, times, venues, organizers, descriptions, and live seat availability accurately.',
        'Offer tailored event recommendations based on interests, department, or schedule.',
      ].join(' ');
  }
}

function buildSystemInstruction(
  role: ChatbotRole,
  events: CampusEventSnapshot[],
  user?: AuthUser
): string {
  const today = new Date().toISOString().slice(0, 10);

  const eventLines =
    events.length > 0
      ? events
          .map((e) => {
            const seatsLeft = Math.max(0, e.capacity - Number(e.registered_count || 0));
            const shortDesc =
              e.description.length > 140 ? `${e.description.slice(0, 137)}...` : e.description;
            return `- [ID ${e.id}] "${e.title}" | Category: ${e.category} | Date: ${e.date} | Time: ${e.time} | Venue: ${e.venue} | Organizer: ${e.organizer} | Seats Left: ${seatsLeft}/${e.capacity} | About: ${shortDesc}`;
          })
          .join('\n')
      : 'No campus events are currently listed in the database.';

  const userContext = user
    ? [
        `Signed-in user: ${user.name} (Role: ${user.role}${user.department ? `, Department: ${user.department}` : ''}${user.year ? `, Year: ${user.year}` : ''}).`,
        fetchUserRegistrationsSummary(user),
      ].join('\n')
    : 'The visitor is currently browsing as a guest (not signed in). If they ask about their personal registrations or QR tickets, politely remind them to sign in first.';

  return `${getRolePersonaInstruction(role)}

Today's date is ${today}.

${userContext}

Live CampusPulse Events Catalog:
${eventLines}

Important Rules:
- Always ground event facts (titles, dates, times, venues, organizers, and seat counts) strictly in the Live CampusPulse Events Catalog above. Never fabricate campus events that are not listed.
- When recommending or referencing a specific campus event, use its exact event title so the user can easily recognize and open it.
- Keep answers clear, conversational, and concise (typically 2–6 sentences or a short bulleted list unless the user asks for a detailed plan or draft).
- Do not output raw HTML tags; use plain text or simple markdown (**bold**, bullet lists).`;
}

function sanitizeHistory(rawHistory: unknown): Content[] {
  if (!Array.isArray(rawHistory)) return [];
  const validItems: HistoryMessage[] = [];

  for (const item of rawHistory) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role === 'user' || rec.role === 'model' ? rec.role : null;
    const text = typeof rec.text === 'string' ? rec.text.trim() : '';
    if (!role || !text) continue;
    validItems.push({ role, text: text.slice(0, MAX_MESSAGE_LENGTH) });
  }

  // Keep only the most recent turns and ensure history starts with a user turn
  const trimmed = validItems.slice(-MAX_HISTORY_TURNS);
  while (trimmed.length > 0 && trimmed[0].role !== 'user') {
    trimmed.shift();
  }

  // Collapse consecutive same-role messages so Gemini receives alternating turns
  const normalized: Content[] = [];
  for (const entry of trimmed) {
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === entry.role && prev.parts?.[0] && 'text' in prev.parts[0]) {
      prev.parts[0].text = `${prev.parts[0].text}\n\n${entry.text}`;
    } else {
      normalized.push({
        role: entry.role,
        parts: [{ text: entry.text }],
      });
    }
  }

  return normalized;
}

function extractReferencedEvents(
  responseText: string,
  events: CampusEventSnapshot[]
): ReferencedEventSummary[] {
  const lowerResponse = responseText.toLowerCase();
  const matched: ReferencedEventSummary[] = [];

  for (const ev of events) {
    if (ev.title.length >= 4 && lowerResponse.includes(ev.title.toLowerCase())) {
      matched.push({
        id: ev.id,
        title: ev.title,
        category: ev.category,
        date: ev.date,
        time: ev.time,
        venue: ev.venue,
        seats_left: Math.max(0, ev.capacity - Number(ev.registered_count || 0)),
      });
    }
    if (matched.length >= 4) break;
  }

  return matched;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown Gemini API error');
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('api key not valid') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      message:
        'Gemini API key authentication failed. Please verify your API key in Settings > Secrets.',
    };
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Rate limit reached for the Gemini API. Please wait a moment and try again, or switch to Fast mode.',
    };
  }

  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'The requested Gemini model is currently unavailable. Please try again shortly.',
    };
  }

  if (lower.includes('gemini_api_key is not configured')) {
    return {
      status: 503,
      message: raw,
    };
  }

  return {
    status: 500,
    message: raw || 'Unable to generate a response right now. Please try again.',
  };
}

function isRetryableError(err: unknown): boolean {
  const raw = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    raw.includes('503') ||
    raw.includes('500') ||
    raw.includes('unavailable') ||
    raw.includes('fetch failed') ||
    raw.includes('econnreset') ||
    raw.includes('etimedout')
  );
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeSseEvent(res: Response, payload: Record<string, unknown>): void {
  if (!res.writableEnded) {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

/**
 * POST /api/chat/stream
 * Streams a multi-turn Gemini response via Server-Sent Events (SSE), grounded in
 * live CampusPulse events and the signed-in user's context.
 */
export async function handleChatStream(req: Request, res: Response): Promise<void> {
  const authReq = req as AuthenticatedRequest;
  const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const rawRole = typeof req.body?.role === 'string' ? req.body.role : 'guide';
  const rawMode = typeof req.body?.mode === 'string' ? req.body.mode : 'standard';

  if (!rawMessage) {
    res.status(400).json({ error: 'Please enter a message to send.' });
    return;
  }

  if (rawMessage.length > MAX_MESSAGE_LENGTH) {
    res.status(400).json({
      error: `Message is too long (maximum ${MAX_MESSAGE_LENGTH} characters).`,
    });
    return;
  }

  const role: ChatbotRole =
    rawRole === 'planner' || rawRole === 'organizer' || rawRole === 'guide' ? rawRole : 'guide';
  const mode: ChatSpeedMode = rawMode === 'fast' ? 'fast' : 'standard';
  const model = getModelForMode(mode);
  const history = sanitizeHistory(req.body?.history);

  let ai: GoogleGenAI;
  try {
    ai = createGeminiClient();
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
    return;
  }

  const eventsSnapshot = fetchCampusEventsSnapshot();
  const systemInstruction = buildSystemInstruction(role, eventsSnapshot, authReq.user);

  // Set up SSE headers before starting the Gemini stream
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let clientAborted = false;
  req.on('close', () => {
    clientAborted = true;
  });

  let fullText = '';
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    if (clientAborted) return;

    try {
      const chat = ai.chats.create({
        model,
        history,
        config: {
          systemInstruction,
        },
      });

      const streamResponse = await chat.sendMessageStream({
        message: rawMessage,
      });

      for await (const chunk of streamResponse) {
        if (clientAborted) return;
        const c = chunk as GenerateContentResponse;
        const delta = c.text ?? '';
        if (delta) {
          fullText += delta;
          writeSseEvent(res, { type: 'delta', text: delta });
        }
      }

      const referencedEvents = extractReferencedEvents(fullText, eventsSnapshot);
      writeSseEvent(res, {
        type: 'done',
        model,
        referencedEvents,
      });
      res.end();
      return;
    } catch (err) {
      lastError = err;
      // Only retry if nothing has streamed yet and the error is transient
      if (fullText.length === 0 && attempt < MAX_RETRIES && isRetryableError(err)) {
        await waitMs(400 * Math.pow(2, attempt));
        continue;
      }
      break;
    }
  }

  if (!clientAborted) {
    const formatted = formatGeminiError(lastError);
    writeSseEvent(res, {
      type: 'error',
      error: formatted.message,
      status: formatted.status,
    });
    res.end();
  }
}
