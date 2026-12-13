import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  BellOff,
  BellRing,
  Calendar,
  Clock,
  Loader2,
  MapPin,
  Pencil,
  Star,
  Ticket,
  X,
} from 'lucide-react';
import {
  EVENT_CATEGORIES,
  type AppRoute,
  type EventCategory,
  type EventItem,
  type StudentTicket,
} from '../types/index.ts';
import { apiGetMyTickets, apiListEvents, apiUnregisterFromEvent } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useFavorites } from '../context/FavoritesContext.tsx';
import { CATEGORY_THEME } from '../config/categoryTheme.ts';
import {
  formatCountdownLabel,
  formatEventDate,
  formatRelativeStartLabel,
  getDaysUntil,
  getMsUntilEventStart,
} from '../utils/format.ts';
import { StudentTicketCard } from '../components/StudentTicketCard.tsx';
import { TicketQrModal } from '../components/TicketQrModal.tsx';
import type { ToastMessage } from '../components/ToastBanner.tsx';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const NOTIFIED_FAVORITES_SESSION_KEY = 'campuspulse_notified_24h_favorites';

type BrowserNotificationState = NotificationPermission | 'unsupported';

function getBrowserNotificationPermission(): BrowserNotificationState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

function readNotifiedFavoriteIds(): Set<number> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.sessionStorage.getItem(NOTIFIED_FAVORITES_SESSION_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0));
  } catch {
    return new Set();
  }
}

function saveNotifiedFavoriteIds(ids: Set<number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(NOTIFIED_FAVORITES_SESSION_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore sessionStorage write errors
  }
}

interface StudentDashboardProps {
  onNavigate: (route: AppRoute) => void;
  onToast: (toast: ToastMessage) => void;
}

type TicketFilter = 'active' | 'all' | 'cancelled';

export function StudentDashboard({ onNavigate, onToast }: StudentDashboardProps) {
  const { user, firestoreWarning, updateProfile } = useAuth();
  const { favoriteIds, removeFavorite, clearFavorites } = useFavorites();
  const [tickets, setTickets] = useState<StudentTicket[]>([]);
  const [allEvents, setAllEvents] = useState<EventItem[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [ticketFilter, setTicketFilter] = useState<TicketFilter>('active');
  const [activeQrTicket, setActiveQrTicket] = useState<StudentTicket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);

  const [editingProfile, setEditingProfile] = useState(false);
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profileDepartment, setProfileDepartment] = useState(user?.department || '');
  const [profileYear, setProfileYear] = useState(user?.year || '2nd Year');
  const [savingProfile, setSavingProfile] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [notificationPermission, setNotificationPermission] = useState<BrowserNotificationState>(
    getBrowserNotificationPermission
  );
  const [requestingNotification, setRequestingNotification] = useState(false);
  const [alertBannerDismissed, setAlertBannerDismissed] = useState(false);

  const loadTickets = () => {
    setLoading(true);
    apiGetMyTickets()
      .then((res) => {
        setTickets(res.tickets);
        setError('');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load your event tickets.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadTickets();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadingEvents(true);
    apiListEvents()
      .then((res) => {
        if (!cancelled) {
          setAllEvents(res.events);
        }
      })
      .catch(() => {
        // Non-blocking: My Interests gracefully handles empty list if events fail to fetch
      })
      .finally(() => {
        if (!cancelled) setLoadingEvents(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (user) {
      setProfileName(user.name);
      setProfileDepartment(user.department || '');
      setProfileYear(user.year || '2nd Year');
    }
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileName.trim().length < 2) {
      onToast({ type: 'error', text: 'Name must be at least 2 characters.' });
      return;
    }
    setSavingProfile(true);
    try {
      await updateProfile({
        name: profileName.trim(),
        department: profileDepartment.trim(),
        year: profileYear.trim(),
      });
      setEditingProfile(false);
      onToast({ type: 'success', text: 'Your profile has been updated.' });
      loadTickets();
    } catch (err) {
      onToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUnregister = async (eventId: number) => {
    setCancellingId(eventId);
    try {
      const res = await apiUnregisterFromEvent(eventId);
      setConfirmCancelId(null);
      onToast({ type: 'success', text: res.message });
      // Reload tickets so the cancelled ticket stays visible with 'Cancelled' status
      loadTickets();
    } catch (err) {
      onToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel registration.',
      });
    } finally {
      setCancellingId(null);
    }
  };

  const activeTickets = useMemo(
    () => tickets.filter((t) => t.status !== 'cancelled'),
    [tickets]
  );

  const cancelledTickets = useMemo(
    () => tickets.filter((t) => t.status === 'cancelled'),
    [tickets]
  );

  const visibleTickets = useMemo(() => {
    if (ticketFilter === 'active') return activeTickets;
    if (ticketFilter === 'cancelled') return cancelledTickets;
    return tickets;
  }, [tickets, activeTickets, cancelledTickets, ticketFilter]);

  // Active events occurring within the next 7 days appear in Upcoming Reminders
  const reminders = useMemo(
    () =>
      activeTickets.filter((ticket) => {
        const days = getDaysUntil(ticket.eventDate);
        return days >= 0 && days <= 7;
      }),
    [activeTickets]
  );

  // Keep 24-hour countdowns accurate while the Student Dashboard stays open
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Resolve starred events from local state and group them by category for "My Interests"
  const starredEvents = useMemo(() => {
    const favSet = new Set(favoriteIds);
    return allEvents.filter((ev) => favSet.has(ev.id));
  }, [allEvents, favoriteIds]);

  // Favorited events starting within the next 24 hours (sorted soonest first)
  const imminentStarredEvents = useMemo(() => {
    const list: Array<{ event: EventItem; msUntilStart: number }> = [];
    for (const ev of starredEvents) {
      const msUntilStart = getMsUntilEventStart(ev.date, ev.time, nowMs);
      if (msUntilStart !== null && msUntilStart > 0 && msUntilStart <= TWENTY_FOUR_HOURS_MS) {
        list.push({ event: ev, msUntilStart });
      }
    }
    list.sort((a, b) => a.msUntilStart - b.msUntilStart);
    return list;
  }, [starredEvents, nowMs]);

  const imminentMsByEventId = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of imminentStarredEvents) {
      map.set(item.event.id, item.msUntilStart);
    }
    return map;
  }, [imminentStarredEvents]);

  // Reset dismissal if the set of imminent favorited events grows
  const imminentIdsSignature = imminentStarredEvents.map((i) => i.event.id).join(',');
  useEffect(() => {
    if (imminentIdsSignature) {
      setAlertBannerDismissed(false);
    }
  }, [imminentIdsSignature]);

  const sendBrowserNotificationsForImminent = useCallback(
    (items: Array<{ event: EventItem; msUntilStart: number }>, forceSend = false): number => {
      if (typeof window === 'undefined' || !('Notification' in window)) return 0;
      if (window.Notification.permission !== 'granted') return 0;

      const notifiedIds = readNotifiedFavoriteIds();
      let sentCount = 0;

      for (const { event, msUntilStart } of items) {
        if (!forceSend && notifiedIds.has(event.id)) continue;
        try {
          const notification = new window.Notification(`Upcoming Interest: ${event.title}`, {
            body: `${formatRelativeStartLabel(msUntilStart)} · ${event.time} at ${event.venue}`,
            tag: `campuspulse-favorite-24h-${event.id}`,
          });
          notification.onclick = () => {
            window.focus();
            onNavigate({ name: 'event-detail', eventId: event.id });
            notification.close();
          };
          notifiedIds.add(event.id);
          sentCount += 1;
        } catch {
          // Some embedded browser contexts disallow constructing Notification directly; visual alert remains active
        }
      }

      if (sentCount > 0) {
        saveNotifiedFavoriteIds(notifiedIds);
      }
      return sentCount;
    },
    [onNavigate]
  );

  // Automatically send deduplicated browser notifications when permission is granted
  useEffect(() => {
    if (loadingEvents || imminentStarredEvents.length === 0) return;
    if (notificationPermission !== 'granted') return;
    sendBrowserNotificationsForImminent(imminentStarredEvents, false);
  }, [
    loadingEvents,
    imminentStarredEvents,
    notificationPermission,
    sendBrowserNotificationsForImminent,
  ]);

  const handleEnableBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      onToast({
        type: 'error',
        text: 'Browser notifications are not supported here. Visual alerts will remain shown on your dashboard.',
      });
      return;
    }

    setRequestingNotification(true);
    try {
      const permission = await window.Notification.requestPermission();
      setNotificationPermission(permission);

      if (permission === 'granted') {
        const sent = sendBrowserNotificationsForImminent(imminentStarredEvents, true);
        onToast({
          type: 'success',
          text:
            sent > 0
              ? `Browser notifications enabled — sent ${sent} alert${sent === 1 ? '' : 's'} for your upcoming interests.`
              : 'Browser notifications enabled for favorited events starting within 24 hours.',
        });
      } else {
        onToast({
          type: 'error',
          text: 'Browser notifications are blocked. Visual alerts will still appear on your dashboard.',
        });
      }
    } catch {
      onToast({
        type: 'error',
        text: 'Could not request browser notification permission. Visual alerts remain active.',
      });
    } finally {
      setRequestingNotification(false);
    }
  };

  const starredByCategory = useMemo(() => {
    const groups: Array<{ category: EventCategory; events: EventItem[] }> = [];
    for (const category of EVENT_CATEGORIES) {
      const matching = starredEvents.filter((ev) => ev.category === category);
      if (matching.length > 0) {
        groups.push({ category, events: matching });
      }
    }
    return groups;
  }, [starredEvents]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      {/* Student Profile Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-slate-200">
        <div>
          <p className="text-sm font-semibold text-blue-700">Student Dashboard</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900">
            Welcome back, {user?.name}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {user?.email}
            {user?.department ? ` · ${user.department}` : ''}
            {user?.year ? ` · ${user.year}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setEditingProfile((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Pencil className="w-3.5 h-3.5" />
            {editingProfile ? 'Close Profile' : 'Edit Profile'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ name: 'events', category: 'All' })}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap"
          >
            Explore More Events
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {firestoreWarning && (
        <div className="px-4 py-3 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-900">
          {firestoreWarning}
        </div>
      )}

      {/* Inline Profile Editor (persisted to Cloud Firestore users/{uid}) */}
      {editingProfile && (
        <form
          onSubmit={handleSaveProfile}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-bold text-slate-900">
              Update Student Profile
            </h2>
            <span className="text-xs text-slate-500">
              {user?.firebase_uid ? 'Synced with Cloud Firestore' : 'Local account'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="profile-name" className="block text-xs font-medium text-slate-600 mb-1.5">
                Full Name
              </label>
              <input
                id="profile-name"
                type="text"
                required
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label htmlFor="profile-dept" className="block text-xs font-medium text-slate-600 mb-1.5">
                Department
              </label>
              <input
                id="profile-dept"
                type="text"
                value={profileDepartment}
                onChange={(e) => setProfileDepartment(e.target.value)}
                placeholder="e.g., Computer Science"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label htmlFor="profile-year" className="block text-xs font-medium text-slate-600 mb-1.5">
                Academic Year
              </label>
              <select
                id="profile-year"
                value={profileYear}
                onChange={(e) => setProfileYear(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600"
              >
                <option value="1st Year">1st Year</option>
                <option value="2nd Year">2nd Year</option>
                <option value="3rd Year">3rd Year</option>
                <option value="4th Year">4th Year</option>
                <option value="Postgraduate">Postgraduate</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingProfile(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60"
            >
              {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Profile
            </button>
          </div>
        </form>
      )}

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Active Tickets</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-slate-900">
            {loading ? '—' : activeTickets.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Coming Up in 7 Days</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-blue-700">
            {loading ? '—' : reminders.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Checked In</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-emerald-700">
            {loading ? '—' : activeTickets.filter((t) => t.status === 'checked_in').length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">My Interests</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-amber-600">
            {loadingEvents ? '—' : starredEvents.length}
          </p>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* 24-Hour Visual Alert Banner for Favorited Events */}
      {!loadingEvents && imminentStarredEvents.length > 0 && !alertBannerDismissed && (
        <section
          role="alert"
          aria-live="polite"
          aria-label="Favorited events starting within 24 hours"
          className="rounded-xl border border-amber-300 bg-amber-50/90 p-5 shadow-xs space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="relative w-9 h-9 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0 mt-0.5">
                <BellRing className="w-4 h-4" aria-hidden="true" />
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5" aria-hidden="true">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-600" />
                </span>
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-amber-950">
                    Starting Within 24 Hours
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums bg-amber-200/80 text-amber-950">
                    {imminentStarredEvents.length}{' '}
                    {imminentStarredEvents.length === 1 ? 'starred event' : 'starred events'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-amber-900/85">
                  {notificationPermission === 'granted'
                    ? 'Browser notifications are active for these favorited events.'
                    : notificationPermission === 'denied' || notificationPermission === 'unsupported'
                      ? 'Showing in-app visual alert (browser notifications are unavailable or blocked).'
                      : 'Enable browser notifications to get desktop alerts alongside this banner.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-start">
              {notificationPermission === 'default' && (
                <button
                  type="button"
                  disabled={requestingNotification}
                  onClick={() => void handleEnableBrowserNotifications()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {requestingNotification ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Enable Browser Alerts
                </button>
              )}
              <button
                type="button"
                onClick={() => setAlertBannerDismissed(true)}
                aria-label="Dismiss 24-hour event alert"
                className="p-1.5 rounded-lg text-amber-800 hover:bg-amber-200/60 transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {imminentStarredEvents.map(({ event, msUntilStart }) => (
              <div
                key={event.id}
                className="bg-white border border-amber-200 rounded-lg p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold bg-amber-100 text-amber-900 tabular-nums">
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      {formatRelativeStartLabel(msUntilStart)}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {formatEventDate(event.date)} · {event.time}
                    </span>
                  </div>
                  <p className="mt-1.5 font-display text-sm font-bold text-slate-900 truncate">
                    {event.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600 truncate">
                    {event.venue}
                    {event.is_registered ? ' · Registered' : ` · ${event.seats_left} seats left`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate({ name: 'event-detail', eventId: event.id })}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0"
                >
                  {event.is_registered ? 'View' : 'Register'}
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Upcoming Reminders (Next 7 Days) */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-blue-700" />
          <h2 className="font-display text-xl font-bold text-slate-900">Upcoming Reminders</h2>
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 animate-pulse space-y-3">
            <div className="h-4 bg-slate-200 rounded w-1/3" />
            <div className="h-4 bg-slate-100 rounded w-2/3" />
          </div>
        ) : reminders.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-600">
            You have no registered events scheduled within the next 7 days.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {reminders.map((item) => (
              <div
                key={item.id}
                className="bg-blue-50/60 border border-blue-200 rounded-xl p-5 flex items-start justify-between gap-4"
              >
                <div>
                  <p className="text-xs font-semibold text-blue-800">
                    {formatCountdownLabel(item.eventDate)} · {item.eventTime}
                  </p>
                  <h3 className="mt-1 font-display text-base font-bold text-slate-900">
                    {item.eventTitle}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    {item.eventVenue} ·{' '}
                    <span className="font-mono text-xs tabular-nums">
                      {formatEventDate(item.eventDate)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0 mt-1">
                  <button
                    type="button"
                    onClick={() => setActiveQrTicket(item)}
                    className="text-xs font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap"
                  >
                    Show QR
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ name: 'event-detail', eventId: item.eventId })}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900 whitespace-nowrap"
                  >
                    Details
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* My Interests (Starred Events Grouped by Category) */}
      <section aria-labelledby="my-interests-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Star className="w-4 h-4 fill-amber-400 text-amber-500 shrink-0" aria-hidden="true" />
            <h2
              id="my-interests-heading"
              className="font-display text-xl font-bold text-slate-900"
            >
              My Interests
            </h2>
            {!loadingEvents && starredEvents.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums bg-amber-50 text-amber-800 border border-amber-200">
                {starredEvents.length} {starredEvents.length === 1 ? 'event' : 'events'}
              </span>
            )}
          </div>

          {!loadingEvents && starredEvents.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
              {notificationPermission === 'default' ? (
                <button
                  type="button"
                  disabled={requestingNotification}
                  onClick={() => void handleEnableBrowserNotifications()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {requestingNotification ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" aria-hidden="true" />
                  ) : (
                    <BellRing className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                  )}
                  Enable 24h Alerts
                </button>
              ) : notificationPermission === 'granted' ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <BellRing className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  24h browser alerts on
                </span>
              ) : notificationPermission === 'denied' ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <BellOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Visual 24h alerts only
                </span>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  clearFavorites();
                  onToast({
                    type: 'success',
                    text: 'Cleared all starred events from My Interests.',
                  });
                }}
                className="text-xs font-semibold text-slate-500 hover:text-red-700 transition-colors"
              >
                Clear all
              </button>
            </div>
          )}
        </div>

        {loadingEvents ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 animate-pulse space-y-3">
            <div className="h-4 bg-slate-200 rounded w-1/4" />
            <div className="h-4 bg-slate-100 rounded w-1/2" />
          </div>
        ) : starredByCategory.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <div className="w-10 h-10 mx-auto rounded-full bg-amber-50 border border-amber-200/80 flex items-center justify-center text-amber-500">
              <Star className="w-5 h-5" aria-hidden="true" />
            </div>
            <p className="mt-3 font-display text-base font-semibold text-slate-900">
              No starred events yet
            </p>
            <p className="mt-1 text-sm text-slate-600 max-w-md mx-auto">
              Tap the star icon on any event card or event page to bookmark sessions you want to
              keep an eye on.
            </p>
            <button
              type="button"
              onClick={() => onNavigate({ name: 'events', category: 'All' })}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
            >
              Discover Events
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {starredByCategory.map(({ category, events: categoryEvents }) => {
              const catTheme = CATEGORY_THEME[category];
              const CatIcon = catTheme.icon;

              return (
                <div
                  key={category}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                >
                  {/* Category Group Header */}
                  <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0"
                        style={{ backgroundColor: catTheme.tint, color: catTheme.color }}
                      >
                        <CatIcon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <h3 className="font-display text-sm font-bold text-slate-900 truncate">
                        {catTheme.label}
                      </h3>
                      <span className="text-xs font-medium text-slate-500 tabular-nums">
                        ({categoryEvents.length})
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onNavigate({ name: 'events', category })}
                      className="text-xs font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap"
                    >
                      More in {catTheme.label}
                    </button>
                  </div>

                  {/* Starred Events List for This Category */}
                  <div className="divide-y divide-slate-200">
                    {categoryEvents.map((ev) => {
                      const isFull = ev.seats_left === 0;
                      const imminentMs = imminentMsByEventId.get(ev.id);
                      return (
                        <div
                          key={ev.id}
                          className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                            imminentMs !== undefined
                              ? 'bg-amber-50/45 hover:bg-amber-50/75'
                              : 'hover:bg-slate-50/60'
                          }`}
                        >
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-700 font-medium">
                                <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                {formatEventDate(ev.date)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                {ev.time}
                              </span>
                              <span aria-hidden="true">·</span>
                              {imminentMs !== undefined ? (
                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 tabular-nums">
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-pulse"
                                    aria-hidden="true"
                                  />
                                  {formatRelativeStartLabel(imminentMs)}
                                </span>
                              ) : (
                                <span className="text-blue-700 font-medium">
                                  {formatCountdownLabel(ev.date)}
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => onNavigate({ name: 'event-detail', eventId: ev.id })}
                              className="text-left font-display text-base font-bold text-slate-900 hover:text-blue-700 transition-colors block"
                            >
                              {ev.title}
                            </button>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                                <span className="truncate">{ev.venue}</span>
                              </span>
                              <span aria-hidden="true">·</span>
                              {ev.is_registered ? (
                                <span className="font-semibold text-emerald-700">Registered</span>
                              ) : isFull ? (
                                <span className="font-semibold text-red-700">Seats full</span>
                              ) : (
                                <span className="font-mono tabular-nums text-slate-600">
                                  {ev.seats_left} / {ev.capacity} seats left
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                            <button
                              type="button"
                              onClick={() => onNavigate({ name: 'event-detail', eventId: ev.id })}
                              className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap"
                            >
                              {ev.is_registered ? 'View Details' : 'View & Register'}
                              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                removeFavorite(ev.id);
                                onToast({
                                  type: 'success',
                                  text: `Removed "${ev.title}" from My Interests.`,
                                });
                              }}
                              aria-label={`Remove ${ev.title} from My Interests`}
                              title="Remove from My Interests"
                              className="p-2 rounded-lg border border-amber-200 bg-amber-50 text-amber-600 hover:bg-amber-100 transition-colors"
                            >
                              <Star className="w-4 h-4 fill-amber-400 text-amber-500" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* My Event Tickets & Registrations */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Ticket className="w-4 h-4 text-blue-700" />
            <h2 className="font-display text-xl font-bold text-slate-900">
              My Registrations &amp; QR Tickets
            </h2>
          </div>

          {cancelledTickets.length > 0 && (
            <div
              role="group"
              aria-label="Filter tickets by status"
              className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto"
            >
              <button
                type="button"
                onClick={() => setTicketFilter('active')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  ticketFilter === 'active'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Active ({activeTickets.length})
              </button>
              <button
                type="button"
                onClick={() => setTicketFilter('all')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  ticketFilter === 'all'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({tickets.length})
              </button>
              <button
                type="button"
                onClick={() => setTicketFilter('cancelled')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  ticketFilter === 'cancelled'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cancelled ({cancelledTickets.length})
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
            Loading your event tickets...
          </div>
        ) : visibleTickets.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
            <p className="font-display text-lg font-semibold text-slate-900">
              {ticketFilter === 'cancelled'
                ? 'No cancelled tickets'
                : "You haven't registered for any events yet"}
            </p>
            <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
              Browse the campus calendar to reserve your seat and instantly receive a scannable QR
              ticket pass.
            </p>
            <button
              type="button"
              onClick={() => onNavigate({ name: 'events', category: 'All' })}
              className="mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
            >
              Browse Events
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {visibleTickets.map((ticket) => (
              <StudentTicketCard
                key={ticket.id}
                ticket={ticket}
                isConfirmingCancel={confirmCancelId === ticket.eventId}
                isCancelling={cancellingId === ticket.eventId}
                onShowQr={(t) => setActiveQrTicket(t)}
                onViewEvent={(eventId) => onNavigate({ name: 'event-detail', eventId })}
                onRequestCancel={(eventId) => setConfirmCancelId(eventId)}
                onConfirmCancel={(eventId) => void handleUnregister(eventId)}
                onKeepRegistration={() => setConfirmCancelId(null)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Full-Screen High-Brightness QR Modal */}
      <TicketQrModal ticket={activeQrTicket} onClose={() => setActiveQrTicket(null)} />
    </div>
  );
}
