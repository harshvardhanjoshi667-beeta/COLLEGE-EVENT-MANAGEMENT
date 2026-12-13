import type { EventCategory } from '../types/index.ts';

export const HERO_IMAGE_URL = '/src/assets/images/hero_campus_events_1795341627359.jpg';

export const CATEGORY_IMAGES: Record<EventCategory, string> = {
  Technical: '/src/assets/images/event_technical_hackathon_1795341629493.jpg',
  Cultural: '/src/assets/images/event_cultural_night_1795341628433.jpg',
  Sports: '/src/assets/images/event_sports_tournament_1795341628220.jpg',
  Workshops: '/src/assets/images/event_design_workshop_1795341659072.jpg',
};

export const CATEGORY_DESCRIPTIONS: Record<EventCategory, string> = {
  Technical: 'Hackathons, coding contests, systems talks, and engineering demos.',
  Cultural: 'Live music showcases, theatre productions, exhibitions, and festivals.',
  Sports: 'Inter-department tournaments, athletics meets, and varsity qualifiers.',
  Workshops: 'Hands-on design studios, robotics labs, and mentored skill sessions.',
};

/**
 * Formats a YYYY-MM-DD date string into a readable label like "Nov 25, 2026".
 */
export function formatEventDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return isoDate;
  }
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Formats a SQLite UTC timestamp into a clean date string for registration records.
 */
export function formatTimestamp(ts: string): string {
  const parsed = new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`);
  if (Number.isNaN(parsed.getTime())) {
    return ts;
  }
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Calculates whole calendar days from today until an event date (YYYY-MM-DD).
 */
export function getDaysUntil(isoDate: string): number {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return 0;
  }
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetMidnight = new Date(parts[0], parts[1] - 1, parts[2]);
  const diffMs = targetMidnight.getTime() - todayMidnight.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Returns a plain-English countdown label for upcoming reminders.
 */
export function formatCountdownLabel(isoDate: string): string {
  const days = getDaysUntil(isoDate);
  if (days < 0) return 'Completed';
  if (days === 0) return 'Happening today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

/**
 * Parses a YYYY-MM-DD date and clock string (e.g., "09:00 AM", "6:30 PM", "14:30", or "10:00 AM - 12:00 PM")
 * into a local epoch timestamp in milliseconds.
 */
export function getEventStartTimestamp(isoDate: string, timeStr: string): number | null {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return null;
  }

  const firstPart = timeStr.split(/\s*(?:-|–|—|\bto\b)\s*/i)[0]?.trim() ?? '';
  const match = firstPart.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);

  let hours = 9;
  let minutes = 0;

  if (match) {
    let parsedHours = Number(match[1]);
    const parsedMinutes = match[2] ? Number(match[2]) : 0;
    const meridiem = match[3]?.toUpperCase();

    if (!Number.isNaN(parsedHours) && !Number.isNaN(parsedMinutes) && parsedMinutes >= 0 && parsedMinutes <= 59) {
      if (meridiem) {
        if (parsedHours >= 1 && parsedHours <= 12) {
          if (meridiem === 'AM' && parsedHours === 12) parsedHours = 0;
          else if (meridiem === 'PM' && parsedHours !== 12) parsedHours += 12;
          hours = parsedHours;
          minutes = parsedMinutes;
        }
      } else if (parsedHours >= 0 && parsedHours <= 23) {
        hours = parsedHours;
        minutes = parsedMinutes;
      }
    }
  }

  return new Date(parts[0], parts[1] - 1, parts[2], hours, minutes, 0, 0).getTime();
}

/**
 * Computes milliseconds remaining until an event starts.
 */
export function getMsUntilEventStart(
  isoDate: string,
  timeStr: string,
  nowMs: number = Date.now()
): number | null {
  const startMs = getEventStartTimestamp(isoDate, timeStr);
  if (startMs === null) return null;
  return startMs - nowMs;
}

/**
 * Formats a positive millisecond duration within 24 hours into a crisp label like "Starts in 4h 20m".
 */
export function formatRelativeStartLabel(msUntilStart: number): string {
  const totalMinutes = Math.max(0, Math.ceil(msUntilStart / 60000));
  if (totalMinutes <= 1) return 'Starting now';
  if (totalMinutes < 60) return `Starts in ${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `Starts in ${hours}h ${mins}m` : `Starts in ${hours}h`;
}
