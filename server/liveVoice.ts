import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import { createTicketId, db } from './db.ts';
import { resolveUserFromToken, type AuthUser } from './auth.ts';

const ALLOWED_VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'] as const;
type VoiceName = (typeof ALLOWED_VOICES)[number];

/**
 * Shared server-side Gemini client with required User-Agent header.
 * Never exposed to client bundles.
 */
function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Please configure it in Settings > Secrets.'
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

const LIVE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'search_events',
    description:
      'Search upcoming college events in CampusPulse by optional category (Technical, Cultural, Sports, Workshops) or keyword, returning event IDs, dates, times, venues, and live seats remaining.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: 'Optional category filter: Technical, Cultural, Sports, or Workshops.',
        },
        search: {
          type: Type.STRING,
          description: 'Optional keyword to match event title, organizer, venue, or description.',
        },
      },
    },
  },
  {
    name: 'get_my_registrations',
    description:
      'Fetch the list of upcoming college events that the currently signed-in student is registered for.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'register_for_event',
    description:
      'Register the currently signed-in user for a college event by its numeric eventId. Enforces duplicate registration and seat capacity checks.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        eventId: {
          type: Type.INTEGER,
          description: 'The numeric ID of the event to register for.',
        },
      },
      required: ['eventId'],
    },
  },
  {
    name: 'unregister_from_event',
    description:
      'Cancel the currently signed-in user registration for a college event by its numeric eventId.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        eventId: {
          type: Type.INTEGER,
          description: 'The numeric ID of the event to unregister from.',
        },
      },
      required: ['eventId'],
    },
  },
];

function buildCampusSummaryForPrompt(user?: AuthUser): string {
  const events = db
    .prepare(
      `
      SELECT
        e.id, e.title, e.category, e.date, e.time, e.venue, e.organizer, e.capacity,
        COUNT(r.id) AS registered_count
      FROM events e
      LEFT JOIN registrations r ON r.event_id = e.id
      GROUP BY e.id
      ORDER BY e.date ASC, e.time ASC
      LIMIT 20
    `
    )
    .all() as Array<{
    id: number;
    title: string;
    category: string;
    date: string;
    time: string;
    venue: string;
    organizer: string;
    capacity: number;
    registered_count: number;
  }>;

  const eventLines = events
    .map(
      (e) =>
        `- [ID ${e.id}] ${e.title} (${e.category}) on ${e.date} at ${e.time}, ${e.venue}, organized by ${e.organizer}, ${Math.max(
          0,
          e.capacity - e.registered_count
        )}/${e.capacity} seats left`
    )
    .join('\n');

  const userSummary = user
    ? `The current user is signed in as ${user.name} (${user.role}${
        user.department ? `, ${user.department}` : ''
      }). You can check their registrations or register/unregister them for events when asked.`
    : 'The current user is browsing as a guest (not signed in). They can explore events, and if they ask to register or check personal registrations, politely let them know to sign in first.';

  const today = new Date().toISOString().slice(0, 10);

  return `You are the CampusPulse Voice Assistant for a college event management portal. Today's date is ${today}.
${userSummary}

Current campus events snapshot:
${eventLines || 'No events currently scheduled.'}

Guidelines:
- Keep spoken answers natural, warm, and concise (1 to 3 short sentences per turn unless the user asks for full details).
- Use the provided tools whenever the user asks to search events, check their registrations, register, or cancel a registration so data stays accurate.
- When confirming a registration or cancellation, mention the event title, date, and venue clearly.
- Never invent events that are not in the database.`;
}

function executeToolCall(
  name: string,
  args: Record<string, unknown> | undefined,
  user: AuthUser | undefined,
  notifyClient: (payload: Record<string, unknown>) => void
): Record<string, unknown> {
  if (name === 'search_events') {
    const category = typeof args?.category === 'string' ? args.category.trim() : '';
    const search = typeof args?.search === 'string' ? args.search.trim() : '';
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (category && ['Technical', 'Cultural', 'Sports', 'Workshops'].includes(category)) {
      conditions.push('e.category = ?');
      params.push(category);
    }
    if (search) {
      conditions.push('(e.title LIKE ? OR e.description LIKE ? OR e.venue LIKE ? OR e.organizer LIKE ?)');
      const pat = `%${search}%`;
      params.push(pat, pat, pat, pat);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `
        SELECT
          e.id, e.title, e.category, e.date, e.time, e.venue, e.organizer, e.capacity,
          COUNT(r.id) AS registered_count
        FROM events e
        LEFT JOIN registrations r ON r.event_id = e.id
        ${where}
        GROUP BY e.id
        ORDER BY e.date ASC, e.time ASC
        LIMIT 12
      `
      )
      .all(...params) as Array<{
      id: number;
      title: string;
      category: string;
      date: string;
      time: string;
      venue: string;
      organizer: string;
      capacity: number;
      registered_count: number;
    }>;

    return {
      events: rows.map((r) => ({
        id: r.id,
        title: r.title,
        category: r.category,
        date: r.date,
        time: r.time,
        venue: r.venue,
        organizer: r.organizer,
        seats_left: Math.max(0, r.capacity - r.registered_count),
        capacity: r.capacity,
      })),
    };
  }

  if (name === 'get_my_registrations') {
    if (!user) {
      return { error: 'User is not signed in. Please ask them to sign in first.' };
    }
    const rows = db
      .prepare(
        `
        SELECT e.id, e.title, e.category, e.date, e.time, e.venue, e.organizer
        FROM registrations r
        JOIN events e ON e.id = r.event_id
        WHERE r.user_id = ?
        ORDER BY e.date ASC, e.time ASC
      `
      )
      .all(user.id);
    return { registrations: rows };
  }

  if (name === 'register_for_event') {
    if (!user) {
      return { error: 'User is not signed in. Ask them to sign in on the Sign In page first.' };
    }
    const eventId = Number(args?.eventId);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return { error: 'Invalid eventId provided.' };
    }

    const tx = db.transaction(() => {
      const event = db
        .prepare('SELECT id, title, date, time, venue, capacity FROM events WHERE id = ?')
        .get(eventId) as
        | { id: number; title: string; date: string; time: string; venue: string; capacity: number }
        | undefined;
      if (!event) {
        return { error: 'Event not found.' };
      }
      const existing = db
        .prepare('SELECT id FROM registrations WHERE event_id = ? AND user_id = ?')
        .get(eventId, user.id);
      if (existing) {
        return { error: `Already registered for ${event.title}.` };
      }
      const countRow = db
        .prepare('SELECT COUNT(*) AS count FROM registrations WHERE event_id = ?')
        .get(eventId) as { count: number };
      if (countRow.count >= event.capacity) {
        return { error: `All ${event.capacity} seats for ${event.title} are full.` };
      }
      db.prepare('INSERT INTO registrations (event_id, user_id) VALUES (?, ?)').run(eventId, user.id);
      const ticketId = createTicketId();
      db.prepare(
        `INSERT INTO tickets (id, event_id, student_id, status) VALUES (?, ?, ?, 'valid')`
      ).run(ticketId, eventId, user.id);
      return {
        success: true,
        message: `Registered ${user.name} for ${event.title} on ${event.date} at ${event.time} (${event.venue}). Your QR ticket is ready in your dashboard.`,
        eventId: event.id,
        ticketId,
        seats_left: Math.max(0, event.capacity - (countRow.count + 1)),
      };
    });

    const result = tx();
    if ('success' in result && result.success) {
      notifyClient({
        type: 'action',
        action: 'registered',
        eventId: result.eventId,
        summary: result.message,
      });
    }
    return result;
  }

  if (name === 'unregister_from_event') {
    if (!user) {
      return { error: 'User is not signed in.' };
    }
    const eventId = Number(args?.eventId);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return { error: 'Invalid eventId provided.' };
    }

    const event = db.prepare('SELECT id, title FROM events WHERE id = ?').get(eventId) as
      | { id: number; title: string }
      | undefined;
    const cancelVoiceTx = db.transaction(() => {
      const checkedIn = db
        .prepare(
          `SELECT id FROM tickets WHERE event_id = ? AND student_id = ? AND status = 'checked_in' LIMIT 1`
        )
        .get(eventId, user.id);
      if (checkedIn) {
        return { error: 'Cannot cancel registration after checking in to the event.' };
      }

      const res = db
        .prepare('DELETE FROM registrations WHERE event_id = ? AND user_id = ?')
        .run(eventId, user.id);

      if (res.changes === 0) {
        return { error: 'No existing registration found for that event.' };
      }

      db.prepare(
        `UPDATE tickets SET status = 'cancelled' WHERE event_id = ? AND student_id = ? AND status = 'valid'`
      ).run(eventId, user.id);

      return { success: true as const };
    });

    const cancelOutcome = cancelVoiceTx();
    if ('error' in cancelOutcome) {
      return cancelOutcome;
    }

    const summary = `Cancelled registration for ${event?.title ?? `Event #${eventId}`}.`;
    notifyClient({
      type: 'action',
      action: 'unregistered',
      eventId,
      summary,
    });
    return { success: true, message: summary };
  }

  return { error: `Unknown tool: ${name}` };
}

/**
 * Attaches a WebSocket server at /api/live-voice that bridges browser microphone
 * PCM audio (16kHz) and speaker PCM audio (24kHz) with Gemini Live API (`gemini-3.8-live`).
 */
export function attachLiveVoiceServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath !== '/api/live-voice') {
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let sessionPromise: Promise<Awaited<ReturnType<GoogleGenAI['live']['connect']>>> | null = null;
    let currentUser: AuthUser | undefined;
    let closed = false;

    const sendToClient = (payload: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeGeminiSession = () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors during teardown
        }
        liveSession = null;
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      // 1. Initialize Live API session when client sends { type: 'init', token?, voiceName? }
      if (msg.type === 'init') {
        if (sessionPromise) return;

        const token = typeof msg.token === 'string' ? msg.token : undefined;
        currentUser = resolveUserFromToken(token);
        const requestedVoice = typeof msg.voiceName === 'string' ? msg.voiceName : 'Zephyr';
        const voiceName: VoiceName = ALLOWED_VOICES.includes(requestedVoice as VoiceName)
          ? (requestedVoice as VoiceName)
          : 'Zephyr';

        try {
          const ai = createGeminiClient();
          const systemInstruction = buildCampusSummaryForPrompt(currentUser);

          sessionPromise = ai.live.connect({
            model: 'gemini-3.8-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: LIVE_TOOLS }],
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                sendToClient({ type: 'ready', voiceName });
              },
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;

                if (content?.interrupted) {
                  sendToClient({ type: 'interrupted' });
                }

                if (content?.inputTranscription?.text) {
                  sendToClient({
                    type: 'input_transcript',
                    text: content.inputTranscription.text,
                  });
                }

                if (content?.outputTranscription?.text) {
                  sendToClient({
                    type: 'output_transcript',
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendToClient({ type: 'audio', audio: part.inlineData.data });
                  }
                }

                if (content?.turnComplete) {
                  sendToClient({ type: 'turn_complete' });
                }

                const calls = message.toolCall?.functionCalls ?? [];
                if (calls.length > 0 && liveSession) {
                  const functionResponses = calls.map((call) => {
                    const result = executeToolCall(
                      call.name || '',
                      (call.args as Record<string, unknown> | undefined) ?? undefined,
                      currentUser,
                      sendToClient
                    );
                    return {
                      id: call.id,
                      name: call.name,
                      response: result,
                    };
                  });

                  try {
                    liveSession.sendToolResponse({ functionResponses });
                  } catch (toolErr) {
                    sendToClient({
                      type: 'error',
                      message:
                        toolErr instanceof Error
                          ? toolErr.message
                          : 'Failed to return tool response to live session.',
                    });
                  }
                }
              },
              onerror: (err: unknown) => {
                const errMessage =
                  err instanceof Error
                    ? err.message
                    : typeof err === 'object' && err !== null && 'message' in err
                      ? String((err as { message: unknown }).message)
                      : 'Live voice session encountered a connection error.';
                sendToClient({ type: 'error', message: errMessage });
              },
              onclose: (event: unknown) => {
                const reason =
                  typeof event === 'object' && event !== null && 'reason' in event
                    ? String((event as { reason: unknown }).reason || '')
                    : '';
                sendToClient({
                  type: 'closed',
                  reason: reason || 'Voice session ended.',
                });
                liveSession = null;
              },
            },
          });

          liveSession = await sessionPromise;
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Unable to connect to Gemini Live voice service.';
          sendToClient({ type: 'error', message });
          clientWs.close();
        }
        return;
      }

      // 2. Forward 16kHz PCM audio chunks from browser mic to Gemini Live
      if (msg.type === 'audio' && typeof msg.audio === 'string' && sessionPromise) {
        const audioData = msg.audio;
        sessionPromise
          .then((session) => {
            if (!closed && liveSession === session) {
              session.sendRealtimeInput({
                audio: { data: audioData, mimeType: 'audio/pcm;rate=16000' },
              });
            }
          })
          .catch(() => {
            // Connection errors already propagated during init
          });
        return;
      }

      // 3. Forward optional typed text message inside the active live session
      if (msg.type === 'text' && typeof msg.text === 'string' && sessionPromise) {
        const textContent = msg.text.trim();
        if (!textContent) return;
        sessionPromise
          .then((session) => {
            if (!closed && liveSession === session) {
              session.sendRealtimeInput({ text: textContent });
            }
          })
          .catch(() => {
            // Connection errors already propagated during init
          });
      }
    });

    clientWs.on('close', () => {
      closed = true;
      closeGeminiSession();
    });

    clientWs.on('error', () => {
      closed = true;
      closeGeminiSession();
    });
  });
}
