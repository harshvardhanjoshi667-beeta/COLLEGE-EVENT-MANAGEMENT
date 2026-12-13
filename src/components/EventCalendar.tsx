import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Calendar as CalendarIcon,
  CalendarDays,
  CalendarPlus,
  CalendarX2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  List,
  Lock,
  MapPin,
  X,
} from 'lucide-react';
import {
  EVENT_CATEGORIES,
  type EventCategory,
  type EventItem,
} from '../types/index.ts';
import { formatEventDate } from '../utils/format.ts';
import {
  ALL_CATEGORY_COLOR,
  CATEGORY_THEME,
  getCategoryFromSearch,
} from '../config/categoryTheme.ts';

interface EventCalendarProps {
  events: EventItem[];
  loading: boolean;
  isSignedIn: boolean;
  initialCategory?: EventCategory | 'All';
  onCategoryChange?: (category: EventCategory | 'All') => void;
  onSelectEvent: (eventId: number) => void;
  onBrowseAll: () => void;
}

type CalendarViewMode = 'calendar' | 'list';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getTodayIso(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function parseIsoDate(iso: string): { year: number; monthIndex: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { year: y, monthIndex: m - 1, day: d };
}

function getLocalDaysDiffFromToday(isoDate: string): number {
  const { year, monthIndex, day } = parseIsoDate(isoDate);
  if (Number.isNaN(year) || Number.isNaN(monthIndex) || Number.isNaN(day)) {
    return 0;
  }
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetMidnight = new Date(year, monthIndex, day);
  return Math.round((targetMidnight.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24));
}

function formatFullDateHeading(iso: string): string {
  const { year, monthIndex, day } = parseIsoDate(iso);
  const date = new Date(year, monthIndex, day);
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatStickyDateHeading(iso: string): string {
  const { year, monthIndex, day } = parseIsoDate(iso);
  const date = new Date(year, monthIndex, day);
  const weekday = date.toLocaleDateString('en-US', { weekday: 'short' });
  const dayNum = date.getDate();
  const monthShort = date.toLocaleDateString('en-US', { month: 'short' });
  return `${weekday}, ${dayNum} ${monthShort}`;
}

function formatMonthLabel(year: number, monthIndex: number): string {
  const date = new Date(year, monthIndex, 1);
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/**
 * Parses a single clock string like "10:00 AM", "6:30 pm", or "14:30" into 24-hour { hours, minutes }.
 */
function parseClockTime(raw: string): { hours: number; minutes: number } | null {
  const match = raw.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3]?.toUpperCase();

  if (Number.isNaN(hours) || Number.isNaN(minutes) || minutes < 0 || minutes > 59) {
    return null;
  }

  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'AM' && hours === 12) hours = 0;
    else if (meridiem === 'PM' && hours !== 12) hours += 12;
  } else if (hours > 23) {
    return null;
  }

  return { hours, minutes };
}

/**
 * Resolves real start and end Date objects from an event's YYYY-MM-DD date and time string.
 * Supports single times ("10:00 AM") and ranges ("10:00 AM - 12:30 PM"). Defaults to 2 hours duration.
 */
function getEventStartEndDates(isoDate: string, timeStr: string): { start: Date; end: Date } {
  const { year, monthIndex, day } = parseIsoDate(isoDate);
  const parts = timeStr.split(/\s*(?:-|–|—|\bto\b)\s*/i).filter(Boolean);

  const parsedStart = parts[0] ? parseClockTime(parts[0]) : null;
  const startHours = parsedStart?.hours ?? 9;
  const startMinutes = parsedStart?.minutes ?? 0;

  const start = new Date(year, monthIndex, day, startHours, startMinutes, 0);

  let end: Date;
  if (parts.length >= 2) {
    const parsedEnd = parseClockTime(parts[1]);
    if (parsedEnd) {
      end = new Date(year, monthIndex, day, parsedEnd.hours, parsedEnd.minutes, 0);
      if (end.getTime() <= start.getTime()) {
        end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
      }
    } else {
      end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    }
  } else {
    end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  }

  return { start, end };
}

function formatCalendarStamp(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}`;
}

function getEventShareUrl(ev: EventItem): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}/events?category=${ev.category.toLowerCase()}&event=${ev.id}`;
}

function buildGoogleCalendarUrl(ev: EventItem): string {
  const { start, end } = getEventStartEndDates(ev.date, ev.time);
  const dates = `${formatCalendarStamp(start)}/${formatCalendarStamp(end)}`;
  const eventUrl = getEventShareUrl(ev);
  const detailsText = [ev.description?.trim(), eventUrl ? `Event link: ${eventUrl}` : '']
    .filter(Boolean)
    .join('\n\n');

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title,
    dates,
    details: detailsText,
    location: ev.venue,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function downloadEventIcs(ev: EventItem): void {
  const { start, end } = getEventStartEndDates(ev.date, ev.time);
  const dtStamp = formatCalendarStamp(new Date());
  const eventUrl = getEventShareUrl(ev);
  const description = [ev.description?.trim(), eventUrl ? `Event link: ${eventUrl}` : '']
    .filter(Boolean)
    .join('\n\n');

  const icsLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CampusPulse//Campus Event Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:campuspulse-event-${ev.id}@campuspulse`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${formatCalendarStamp(start)}`,
    `DTEND:${formatCalendarStamp(end)}`,
    `SUMMARY:${escapeIcsText(ev.title)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    `LOCATION:${escapeIcsText(ev.venue)}`,
    ...(eventUrl ? [`URL:${eventUrl}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const blob = new Blob([`${icsLines.join('\r\n')}\r\n`], {
    type: 'text/calendar;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const slug = ev.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${slug || `event-${ev.id}`}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getEventSortMinutes(timeStr: string): number {
  const firstPart = timeStr.split(/\s*(?:-|–|—|\bto\b)\s*/i)[0] ?? '';
  const parsed = parseClockTime(firstPart);
  return parsed ? parsed.hours * 60 + parsed.minutes : 0;
}

/**
 * Countdown pill badge calculated from today's local midnight.
 */
function CountdownBadge({ isoDate }: { isoDate: string }) {
  const days = getLocalDaysDiffFromToday(isoDate);

  if (days === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200 whitespace-nowrap shrink-0">
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-red-600" />
        </span>
        Today
      </span>
    );
  }

  if (days === 1) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap shrink-0">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" />
        Tomorrow
      </span>
    );
  }

  if (days < 0) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 whitespace-nowrap shrink-0">
        Past
      </span>
    );
  }

  if (days <= 7) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap shrink-0 tabular-nums">
        In {days} days
      </span>
    );
  }

  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0 tabular-nums">
      In {days} days
    </span>
  );
}

/**
 * Live seats progress bar with dynamic urgency color thresholds and ARIA attributes.
 */
function SeatsProgressBar({ event }: { event: EventItem }) {
  const capacity = Math.max(0, Number(event.capacity) || 0);
  const seatsLeft = Math.max(0, Number(event.seats_left) || 0);
  const booked = Math.min(
    capacity,
    Math.max(0, Number(event.registered_count) ?? Math.max(0, capacity - seatsLeft))
  );
  const filledPercent = capacity > 0 ? Math.min(100, Math.round((booked / capacity) * 100)) : 0;
  const leftPercent = capacity > 0 ? (seatsLeft / capacity) * 100 : 0;

  let barColorClass = 'bg-emerald-500';
  let statusBadge: { label: string; className: string } | null = null;

  if (seatsLeft === 0) {
    barColorClass = 'bg-slate-400';
    statusBadge = {
      label: 'Sold out',
      className: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  } else if (leftPercent < 15) {
    barColorClass = 'bg-red-500';
    statusBadge = {
      label: 'Almost full',
      className: 'bg-red-50 text-red-700 border-red-200',
    };
  } else if (leftPercent <= 40) {
    barColorClass = 'bg-amber-500';
    statusBadge = {
      label: 'Filling fast',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-baseline gap-1.5 min-w-0">
          {seatsLeft === 0 ? (
            <span className="font-semibold text-slate-600">Sold out</span>
          ) : (
            <span className="font-semibold text-slate-800 tabular-nums">
              {seatsLeft} {seatsLeft === 1 ? 'seat' : 'seats'} left
            </span>
          )}
          <span className="text-[11px] text-slate-400 tabular-nums">of {capacity}</span>
        </div>

        {statusBadge && (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap shrink-0 ${statusBadge.className}`}
          >
            {statusBadge.label}
          </span>
        )}
      </div>

      <div
        role="progressbar"
        aria-label={`${seatsLeft} of ${capacity} seats left`}
        aria-valuenow={booked}
        aria-valuemin={0}
        aria-valuemax={capacity}
        className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${barColorClass}`}
          style={{ width: `${seatsLeft === 0 ? 100 : filledPercent}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Interactive monthly Campus Event Calendar for the Home page.
 */
export function EventCalendar({
  events,
  loading,
  isSignedIn,
  initialCategory = 'All',
  onCategoryChange,
  onSelectEvent,
  onBrowseAll,
}: EventCalendarProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const todayParts = useMemo(() => parseIsoDate(todayIso), [todayIso]);

  const [viewYear, setViewYear] = useState(todayParts.year);
  const [viewMonth, setViewMonth] = useState(todayParts.monthIndex);
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [categoryFilter, setCategoryFilter] = useState<EventCategory | 'All'>(() => {
    const fromUrl = getCategoryFromSearch();
    return fromUrl !== 'All' ? fromUrl : initialCategory;
  });
  const [registeredOnly, setRegisteredOnly] = useState(false);
  const [hasInitializedSelection, setHasInitializedSelection] = useState(false);

  // Default to List view under 768px and Calendar view on desktop; remember user choice in state
  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
      return 'list';
    }
    return 'calendar';
  });

  // Mobile bottom sheet for tapping a date cell in Calendar view
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  // Active dropdown menu for "Download .ics" keyed by surface + event id
  const [openCalendarMenuKey, setOpenCalendarMenuKey] = useState<string | null>(null);
  // Tap hint when a logged-out user taps "My Schedule Only" on touch devices
  const [showSignedOutHint, setShowSignedOutHint] = useState(false);

  const dropdownContainerRef = useRef<HTMLDivElement | null>(null);
  const prevInitialCategoryRef = useRef<EventCategory | 'All'>(initialCategory);

  // Keep synced with URL ?category= on browser navigation (popstate)
  useEffect(() => {
    const handlePopState = () => {
      const urlCat = getCategoryFromSearch();
      setCategoryFilter(urlCat);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Sync with parent initialCategory only when the prop genuinely changes after mount
  useEffect(() => {
    if (prevInitialCategoryRef.current !== initialCategory) {
      prevInitialCategoryRef.current = initialCategory;
      setCategoryFilter(initialCategory);
    }
  }, [initialCategory]);

  // Close .ics dropdown when clicking outside or pressing Escape
  useEffect(() => {
    if (openCalendarMenuKey === null) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownContainerRef.current &&
        !dropdownContainerRef.current.contains(e.target as Node)
      ) {
        setOpenCalendarMenuKey(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenCalendarMenuKey(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openCalendarMenuKey]);

  // Close mobile bottom sheet on Escape
  useEffect(() => {
    if (!mobileSheetOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSheetOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileSheetOpen]);

  // Auto-hide mobile signed-out hint after 3.2 seconds
  useEffect(() => {
    if (!showSignedOutHint) return;
    const timer = window.setTimeout(() => setShowSignedOutHint(false), 3200);
    return () => window.clearTimeout(timer);
  }, [showSignedOutHint]);

  const handleSelectCategory = (cat: EventCategory | 'All') => {
    setCategoryFilter(cat);
    onCategoryChange?.(cat);
  };

  // Filter events by category and optional "My Schedule Only" toggle
  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (categoryFilter !== 'All' && ev.category !== categoryFilter) return false;
      if (registeredOnly && !ev.is_registered) return false;
      return true;
    });
  }, [events, categoryFilter, registeredOnly]);

  // Reset "My Schedule Only" toggle if the user logs out
  useEffect(() => {
    if (!isSignedIn && registeredOnly) {
      setRegisteredOnly(false);
    }
  }, [isSignedIn, registeredOnly]);

  // On initial load, automatically focus the earliest upcoming event's date & month
  useEffect(() => {
    if (hasInitializedSelection || loading || events.length === 0) return;
    const nextUpcoming = events.find((ev) => ev.date >= todayIso) ?? events[0];
    if (nextUpcoming) {
      const parsed = parseIsoDate(nextUpcoming.date);
      setViewYear(parsed.year);
      setViewMonth(parsed.monthIndex);
      setSelectedDate(nextUpcoming.date);
    }
    setHasInitializedSelection(true);
  }, [events, loading, todayIso, hasInitializedSelection]);

  // Map YYYY-MM-DD -> EventItem[] sorted by start time
  const eventsByDate = useMemo(() => {
    const map = new Map<string, EventItem[]>();
    for (const ev of filteredEvents) {
      const list = map.get(ev.date) ?? [];
      list.push(ev);
      map.set(ev.date, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => getEventSortMinutes(a.time) - getEventSortMinutes(b.time));
    }
    return map;
  }, [filteredEvents]);

  // Build calendar cells (35 or 42 cells)
  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const totalNeeded = firstDayOfWeek + daysInMonth;
    const totalCells = totalNeeded <= 35 ? 35 : 42;

    const cells: Array<{
      iso: string;
      day: number;
      inCurrentMonth: boolean;
    }> = [];

    for (let i = 0; i < totalCells; i++) {
      if (i < firstDayOfWeek) {
        const day = daysInPrevMonth - firstDayOfWeek + i + 1;
        const prevDate = new Date(viewYear, viewMonth - 1, day);
        cells.push({
          iso: toIsoDate(prevDate.getFullYear(), prevDate.getMonth(), prevDate.getDate()),
          day,
          inCurrentMonth: false,
        });
      } else if (i < firstDayOfWeek + daysInMonth) {
        const day = i - firstDayOfWeek + 1;
        cells.push({
          iso: toIsoDate(viewYear, viewMonth, day),
          day,
          inCurrentMonth: true,
        });
      } else {
        const day = i - (firstDayOfWeek + daysInMonth) + 1;
        const nextDate = new Date(viewYear, viewMonth + 1, day);
        cells.push({
          iso: toIsoDate(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()),
          day,
          inCurrentMonth: false,
        });
      }
    }

    return cells;
  }, [viewYear, viewMonth]);

  // Filtered events falling in the currently viewed month
  const eventsInCurrentMonth = useMemo(() => {
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
    return filteredEvents
      .filter((ev) => ev.date.startsWith(prefix))
      .sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return getEventSortMinutes(a.time) - getEventSortMinutes(b.time);
      });
  }, [filteredEvents, viewYear, viewMonth]);

  // Grouped events by date for List view
  const groupedMonthEvents = useMemo(() => {
    const groups: Array<{ date: string; items: EventItem[] }> = [];
    for (const ev of eventsInCurrentMonth) {
      const last = groups[groups.length - 1];
      if (last && last.date === ev.date) {
        last.items.push(ev);
      } else {
        groups.push({ date: ev.date, items: [ev] });
      }
    }
    return groups;
  }, [eventsInCurrentMonth]);

  const selectedDayEvents = eventsByDate.get(selectedDate) ?? [];

  const nextAvailableEvent = useMemo(() => {
    return (
      filteredEvents.find((ev) => ev.date >= selectedDate && ev.date !== selectedDate) ??
      filteredEvents.find((ev) => ev.date >= todayIso) ??
      filteredEvents[0]
    );
  }, [filteredEvents, selectedDate, todayIso]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    setViewYear(todayParts.year);
    setViewMonth(todayParts.monthIndex);
    setSelectedDate(todayIso);
  };

  const handleSelectCell = (iso: string, inCurrentMonth: boolean) => {
    setSelectedDate(iso);
    if (!inCurrentMonth) {
      const parsed = parseIsoDate(iso);
      setViewYear(parsed.year);
      setViewMonth(parsed.monthIndex);
    }
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
      setMobileSheetOpen(true);
    }
  };

  const handleJumpToEventDate = (iso: string) => {
    const parsed = parseIsoDate(iso);
    setViewYear(parsed.year);
    setViewMonth(parsed.monthIndex);
    setSelectedDate(iso);
  };

  const renderEventActionButtons = (
    ev: EventItem,
    surface: 'panel' | 'sheet' | 'list',
    compact = false
  ) => {
    const isSoldOut = ev.seats_left === 0 && !ev.is_registered;
    const menuKey = `${surface}-${ev.id}`;
    const isMenuOpen = openCalendarMenuKey === menuKey;
    const googleCalUrl = buildGoogleCalendarUrl(ev);

    return (
      <div className={`mt-4 flex flex-wrap items-center gap-2 ${compact ? '' : 'pt-1'}`}>
        {/* Primary Action Button */}
        {!isSignedIn ? (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Sign in to register
          </button>
        ) : ev.is_registered ? (
          <button
            type="button"
            onClick={() => onSelectEvent(ev.id)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Registered
          </button>
        ) : isSoldOut ? (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed whitespace-nowrap"
          >
            Sold out
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onSelectEvent(ev.id)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            View details &amp; register
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>
        )}

        {/* Secondary Split Button: Add to Google Calendar + Download .ics Dropdown */}
        <div
          ref={isMenuOpen ? dropdownContainerRef : undefined}
          className="relative inline-flex rounded-lg shadow-xs"
        >
          <a
            href={googleCalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-l-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <CalendarPlus className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span>Add to Google Calendar</span>
          </a>
          <button
            type="button"
            aria-label={`More calendar options for ${ev.title}`}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            onClick={(e) => {
              e.stopPropagation();
              setOpenCalendarMenuKey(isMenuOpen ? null : menuKey);
            }}
            className="inline-flex items-center justify-center px-2 py-2 text-slate-600 bg-white border border-l-0 border-slate-300 rounded-r-lg hover:bg-slate-50 hover:text-slate-900 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                isMenuOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {isMenuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1.5 z-30 min-w-[160px] rounded-xl bg-white border border-slate-200 shadow-lg py-1"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  downloadEventIcs(ev);
                  setOpenCalendarMenuKey(null);
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                Download .ics
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderSelectedDayContent = (surface: 'panel' | 'sheet') => (
    <>
      <div className="px-5 py-4 border-b border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-blue-700">Selected Date</p>
          <CountdownBadge isoDate={selectedDate} />
        </div>
        <h3 className="mt-1 font-display text-base font-bold text-slate-900">
          {formatFullDateHeading(selectedDate)}
        </h3>
        <p className="mt-1 text-xs font-medium tabular-nums text-slate-500">
          {selectedDayEvents.length === 0
            ? 'No events scheduled'
            : `${selectedDayEvents.length} ${
                selectedDayEvents.length === 1 ? 'event' : 'events'
              } scheduled`}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50">
        {selectedDayEvents.length > 0 ? (
          selectedDayEvents.map((ev) => {
            const evTheme = CATEGORY_THEME[ev.category];
            const EvIcon = evTheme.icon;

            return (
              <article
                key={ev.id}
                className="p-4 rounded-xl bg-white border border-slate-200 shadow-xs hover:border-slate-300 transition-colors"
              >
                {/* Top row: Category pill + Countdown badge */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
                    style={{ backgroundColor: evTheme.tint, color: evTheme.color }}
                  >
                    <EvIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                    {evTheme.label}
                  </span>
                  <CountdownBadge isoDate={ev.date} />
                </div>

                {/* Title */}
                <button
                  type="button"
                  onClick={() => onSelectEvent(ev.id)}
                  className="mt-2.5 text-left font-display text-base font-bold text-slate-900 hover:text-blue-700 transition-colors block leading-snug focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded"
                >
                  {ev.title}
                </button>

                {/* Time & Venue */}
                <div className="mt-2.5 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-1.5 font-medium tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span>{ev.time}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">{ev.venue}</span>
                  </div>
                </div>

                {/* Seats Progress Bar */}
                <SeatsProgressBar event={ev} />

                {/* Primary & Secondary Action Buttons */}
                {renderEventActionButtons(ev, surface)}
              </article>
            );
          })
        ) : (
          <div className="p-5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between space-y-5">
            <div>
              <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500">
                <CalendarIcon className="w-4 h-4" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">Open day on the calendar</p>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                {registeredOnly
                  ? 'You have no registered events on this date.'
                  : 'There are no campus events matching your current filter on this date.'}
              </p>

              {nextAvailableEvent && (
                <button
                  type="button"
                  onClick={() => handleJumpToEventDate(nextAvailableEvent.date)}
                  className="mt-4 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                >
                  Jump to next event ({formatEventDate(nextAvailableEvent.date)})
                </button>
              )}
            </div>

            {filteredEvents.length > 0 && (
              <div className="pt-4 border-t border-slate-200">
                <p className="text-xs font-semibold text-slate-700">Next scheduled dates</p>
                <div className="mt-2.5 divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white overflow-hidden">
                  {filteredEvents.slice(0, 3).map((ev) => {
                    const evTheme = CATEGORY_THEME[ev.category];
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => handleJumpToEventDate(ev.date)}
                        className="w-full px-3 py-2.5 text-left hover:bg-slate-50 transition-colors flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            aria-hidden="true"
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: evTheme.color }}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {ev.title}
                            </p>
                            <p className="text-[11px] tabular-nums text-slate-500 mt-0.5">
                              {formatEventDate(ev.date)} · {ev.time}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-blue-700 shrink-0">
                          Show
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Link */}
      <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-500">
          {registeredOnly ? 'Showing registered only' : 'All matching events'}
        </span>
        <button
          type="button"
          onClick={onBrowseAll}
          className="font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap"
        >
          Full directory
        </button>
      </div>
    </>
  );

  return (
    <section
      aria-labelledby="campus-schedule-heading"
      className="bg-white border-y border-slate-200 overflow-x-clip"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        {/* Section Header + Non-Clipping Responsive Filters */}
        <div className="flex flex-col gap-5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="campus-schedule-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
              >
                Campus Event Calendar
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Select any date to inspect scheduled sessions, venues, and remaining seats.
              </p>
            </div>
          </div>

          {/* Filter Bar: Horizontally scrollable with snap & right-edge fade on mobile; wraps cleanly onto 2 lines on desktop */}
          <div className="relative min-w-0">
            <div
              role="tablist"
              aria-label="Filter calendar by category"
              className="flex items-center gap-2 flex-nowrap overflow-x-auto snap-x snap-mandatory pb-1 pr-8 md:pr-0 md:pb-0 md:flex-wrap md:overflow-visible [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              {(['All', ...EVENT_CATEGORIES] as const).map((cat) => {
                const active = categoryFilter === cat;
                const theme = cat === 'All' ? null : CATEGORY_THEME[cat];
                const chipColor = theme ? theme.color : ALL_CATEGORY_COLOR;

                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectCategory(cat)}
                    style={
                      active
                        ? { backgroundColor: chipColor, borderColor: chipColor, color: '#FFFFFF' }
                        : undefined
                    }
                    className={`snap-start inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-full border transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                      active
                        ? 'shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: active ? 'rgba(255, 255, 255, 0.92)' : chipColor,
                      }}
                    />
                    {cat}
                  </button>
                );
              })}

              {/* Divider on desktop */}
              <span
                aria-hidden="true"
                className="hidden md:inline-block h-5 w-px bg-slate-200 mx-0.5 shrink-0"
              />

              {/* My Schedule Only Toggle with Tooltip when Logged Out */}
              <div className="relative group snap-start shrink-0">
                <button
                  type="button"
                  aria-pressed={isSignedIn ? registeredOnly : false}
                  aria-disabled={!isSignedIn}
                  title={!isSignedIn ? 'Sign in to see your schedule' : undefined}
                  onClick={() => {
                    if (!isSignedIn) {
                      setShowSignedOutHint(true);
                      return;
                    }
                    setRegisteredOnly((prev) => !prev);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-full border transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    !isSignedIn
                      ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed'
                      : registeredOnly
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-4 h-4 rounded-full inline-flex items-center justify-center transition-colors ${
                      !isSignedIn
                        ? 'bg-slate-200/80 text-slate-400'
                        : registeredOnly
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    <Check className="w-2.5 h-2.5" strokeWidth={3} />
                  </span>
                  My Schedule Only
                </button>

                {/* Desktop hover/focus tooltip when logged out */}
                {!isSignedIn && (
                  <div
                    role="tooltip"
                    className="hidden md:block pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute left-1/2 -translate-x-1/2 bottom-full mb-2 z-20 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-medium whitespace-nowrap shadow-md"
                  >
                    Sign in to see your schedule
                  </div>
                )}
              </div>
            </div>

            {/* Right-edge scroll fade indicator on mobile */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-0 top-0 bottom-1 w-10 bg-gradient-to-l from-white via-white/85 to-transparent md:hidden"
            />
          </div>

          {/* Mobile touch feedback when tapping "My Schedule Only" while logged out */}
          {!isSignedIn && showSignedOutHint && (
            <p className="text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:hidden">
              Sign in to see your schedule.
            </p>
          )}
        </div>

        {/* Main Calendar / List Container */}
        <div className="mt-6 border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-xs">
          {/* Shared Month & View Mode Controls Bar */}
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div className="min-w-0">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {formatMonthLabel(viewYear, viewMonth)}
              </h3>
              <p className="text-xs font-medium tabular-nums text-slate-500 mt-0.5">
                {loading
                  ? 'Loading schedule...'
                  : `${eventsInCurrentMonth.length} ${
                      eventsInCurrentMonth.length === 1 ? 'event' : 'events'
                    } this month`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Segmented Toggle: Calendar | List */}
              <div
                role="group"
                aria-label="Calendar display view"
                className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/75 border border-slate-200"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === 'calendar'}
                  onClick={() => setViewMode('calendar')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                    viewMode === 'calendar'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Calendar</span>
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === 'list'}
                  onClick={() => setViewMode('list')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                    viewMode === 'list'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>List</span>
                </button>
              </div>

              {/* Today & Month Arrows */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleJumpToday}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Previous month"
                  className="p-2 text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  aria-label="Next month"
                  className="p-2 text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {viewMode === 'calendar' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
              {/* Left Column: Monthly Grid */}
              <div className="lg:col-span-8 flex flex-col border-b lg:border-b-0 lg:border-r border-slate-200 min-w-0">
                {/* Weekday Header Row */}
                <div className="grid grid-cols-7 border-b border-slate-200 bg-white">
                  {WEEKDAYS.map((dayName) => (
                    <div
                      key={dayName}
                      className="py-2.5 text-center text-xs font-semibold text-slate-500"
                    >
                      {dayName}
                    </div>
                  ))}
                </div>

                {/* Days Grid */}
                {loading ? (
                  <div className="grid grid-cols-7 flex-1 animate-pulse">
                    {Array.from({ length: 35 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="min-h-[64px] md:min-h-[96px] p-2 border-r border-b border-slate-100 last:border-r-0"
                      >
                        <div className="h-5 w-5 bg-slate-200 rounded-full" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-7 flex-1">
                    {calendarCells.map((cell, index) => {
                      const dayEvents = eventsByDate.get(cell.iso) ?? [];
                      const isToday = cell.iso === todayIso;
                      const isSelected = cell.iso === selectedDate;
                      const isPast = cell.iso < todayIso;
                      const hasRegistered = dayEvents.some((ev) => ev.is_registered);
                      const isLastCol = (index + 1) % 7 === 0;
                      const overflowCount = Math.max(0, dayEvents.length - 3);

                      return (
                        <button
                          key={cell.iso}
                          type="button"
                          onClick={() => handleSelectCell(cell.iso, cell.inCurrentMonth)}
                          aria-label={`${formatEventDate(cell.iso)}, ${dayEvents.length} ${
                            dayEvents.length === 1 ? 'event' : 'events'
                          }`}
                          aria-pressed={isSelected}
                          className={`min-h-[64px] md:min-h-[98px] p-1.5 md:p-2 text-left flex flex-col border-b border-slate-200 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-600 min-w-0 ${
                            isLastCol ? '' : 'border-r border-slate-200'
                          } ${
                            isSelected
                              ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-600 z-[1]'
                              : cell.inCurrentMonth
                                ? 'bg-white hover:bg-slate-50'
                                : 'bg-slate-50/75 hover:bg-slate-100/75'
                          } ${isPast && !isSelected ? 'opacity-60 hover:opacity-85' : ''}`}
                        >
                          {/* Date number row */}
                          <div className="flex items-center justify-between gap-1 w-full">
                            <span
                              className={`text-xs tabular-nums leading-none inline-flex items-center justify-center shrink-0 ${
                                isToday
                                  ? 'w-6 h-6 rounded-full bg-blue-600 text-white font-semibold shadow-xs'
                                  : isSelected
                                    ? 'w-6 h-6 rounded-full text-blue-700 font-bold'
                                    : cell.inCurrentMonth
                                      ? 'w-6 h-6 rounded-full text-slate-800 font-medium'
                                      : 'w-6 h-6 rounded-full text-slate-400 font-normal'
                              }`}
                            >
                              {cell.day}
                            </span>

                            {hasRegistered && (
                              <span
                                title="Registered for an event on this day"
                                className="w-4 h-4 rounded-full bg-emerald-100 text-emerald-700 inline-flex items-center justify-center shrink-0"
                              >
                                <Check className="w-2.5 h-2.5" strokeWidth={3} aria-hidden="true" />
                              </span>
                            )}
                          </div>

                          {/* Event Indicators */}
                          {dayEvents.length > 0 && (
                            <div className="mt-1.5 w-full min-w-0">
                              {/* Mobile (< md): Colored Dots Only (max 3) + "+N" */}
                              <div className="flex md:hidden flex-wrap items-center gap-1 pt-0.5">
                                {dayEvents.slice(0, 3).map((ev) => (
                                  <span
                                    key={ev.id}
                                    aria-hidden="true"
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: CATEGORY_THEME[ev.category].color }}
                                  />
                                ))}
                                {overflowCount > 0 && (
                                  <span className="text-[10px] font-semibold tabular-nums text-slate-500 leading-none">
                                    +{overflowCount}
                                  </span>
                                )}
                              </div>

                              {/* Desktop (md+): Mini Event Title Chips (max 3) + "+N" */}
                              <div className="hidden md:flex flex-col gap-1">
                                {dayEvents.slice(0, 3).map((ev) => {
                                  const evTheme = CATEGORY_THEME[ev.category];
                                  return (
                                    <div
                                      key={ev.id}
                                      style={{
                                        backgroundColor: evTheme.tint,
                                        color: evTheme.color,
                                      }}
                                      className="text-[11px] leading-tight font-medium truncate px-1.5 py-0.5 rounded-md"
                                      title={`${ev.time} · ${ev.title}`}
                                    >
                                      {ev.title}
                                    </div>
                                  );
                                })}
                                {overflowCount > 0 && (
                                  <span className="text-[10px] font-semibold tabular-nums text-slate-500 pl-1 leading-tight">
                                    +{overflowCount}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Column (Desktop) / Below Grid (Tablet & Mobile): Selected Day Details Panel */}
              <div className="lg:col-span-4 flex flex-col bg-slate-50/50 min-w-0">
                {renderSelectedDayContent('panel')}
              </div>
            </div>
          ) : (
            /* List View: Current month events grouped by date with sticky headers */
            <div className="bg-white min-w-0">
              {loading ? (
                <div className="p-5 space-y-4 animate-pulse">
                  {[0, 1, 2].map((idx) => (
                    <div key={idx} className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                      <div className="h-4 w-32 bg-slate-200 rounded" />
                      <div className="h-5 w-3/4 bg-slate-200 rounded" />
                      <div className="h-3.5 w-1/2 bg-slate-100 rounded" />
                    </div>
                  ))}
                </div>
              ) : groupedMonthEvents.length === 0 ? (
                <div className="px-6 py-14 text-center flex flex-col items-center justify-center">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                    <CalendarX2 className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <p className="mt-3.5 font-display text-base font-bold text-slate-900">
                    No events this month
                  </p>
                  <p className="mt-1 text-xs text-slate-500 max-w-sm">
                    {registeredOnly
                      ? `You have no registered events in ${formatMonthLabel(viewYear, viewMonth)}.`
                      : `There are no matching campus events scheduled in ${formatMonthLabel(viewYear, viewMonth)}.`}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {nextAvailableEvent && (
                      <button
                        type="button"
                        onClick={() => handleJumpToEventDate(nextAvailableEvent.date)}
                        className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                      >
                        Jump to next event ({formatEventDate(nextAvailableEvent.date)})
                      </button>
                    )}
                    {categoryFilter !== 'All' && (
                      <button
                        type="button"
                        onClick={() => handleSelectCategory('All')}
                        className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                      >
                        Show all categories
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="max-h-[680px] overflow-y-auto divide-y divide-slate-200">
                  {groupedMonthEvents.map((group) => (
                    <div key={group.date} className="bg-white">
                      {/* Sticky Date Header */}
                      <div className="sticky top-0 z-10 px-4 sm:px-6 py-2.5 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-display text-sm font-bold text-slate-900 truncate">
                            {formatStickyDateHeading(group.date)}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <CountdownBadge isoDate={group.date} />
                        </div>
                        <span className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">
                          {group.items.length} {group.items.length === 1 ? 'event' : 'events'}
                        </span>
                      </div>

                      {/* Compact Event Cards for This Date */}
                      <div className="p-4 sm:px-6 space-y-3">
                        {group.items.map((ev) => {
                          const evTheme = CATEGORY_THEME[ev.category];
                          const EvIcon = evTheme.icon;

                          return (
                            <article
                              key={ev.id}
                              onClick={() => setSelectedDate(ev.date)}
                              className="flex items-stretch gap-3.5 p-3.5 sm:p-4 rounded-xl bg-white border border-slate-200 hover:border-slate-300 hover:shadow-xs transition-all"
                            >
                              {/* Left Category Color Bar */}
                              <div
                                aria-hidden="true"
                                className="w-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: evTheme.color }}
                              />

                              {/* Card Body */}
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold"
                                    style={{ backgroundColor: evTheme.tint, color: evTheme.color }}
                                  >
                                    <EvIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    {evTheme.label}
                                  </span>

                                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 tabular-nums">
                                    <Clock
                                      className="w-3.5 h-3.5 text-slate-400 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>{ev.time}</span>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => onSelectEvent(ev.id)}
                                  className="mt-2 text-left font-display text-base font-bold text-slate-900 hover:text-blue-700 transition-colors block leading-snug"
                                >
                                  {ev.title}
                                </button>

                                <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-600">
                                  <MapPin
                                    className="w-3.5 h-3.5 text-slate-400 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{ev.venue}</span>
                                </div>

                                {/* Seats Progress Bar */}
                                <SeatsProgressBar event={ev} />

                                {/* Actions */}
                                {renderEventActionButtons(ev, 'list', true)}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Footer Bar */}
              <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">
                  {registeredOnly ? 'Showing registered only' : 'All matching events this month'}
                </span>
                <button
                  type="button"
                  onClick={onBrowseAll}
                  className="font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap"
                >
                  Full directory
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Bottom Sheet when tapping a date cell in Calendar View */}
      {mobileSheetOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={`Events for ${formatFullDateHeading(selectedDate)}`}
        >
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setMobileSheetOpen(false)}
          />

          {/* Bottom Sheet Panel */}
          <div className="relative z-10 w-full max-h-[85vh] bg-white rounded-t-2xl shadow-2xl border-t border-slate-200 flex flex-col overflow-hidden">
            {/* Drag Handle & Close */}
            <div className="px-4 pt-2.5 pb-1.5 flex items-center justify-between border-b border-slate-100 bg-white">
              <div className="w-8" aria-hidden="true" />
              <div className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                aria-label="Close date details"
                className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto flex flex-col">
              {renderSelectedDayContent('sheet')}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
