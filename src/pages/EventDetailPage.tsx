import { useEffect, useState } from 'react';
import { ArrowLeft, Calendar, Clock, MapPin, Users, Loader2, CheckCircle2, Star } from 'lucide-react';
import type { AppRoute, EventItem } from '../types/index.ts';
import {
  apiGetEvent,
  apiRegisterForEvent,
  apiUnregisterFromEvent,
} from '../services/api.ts';
import { formatCountdownLabel, formatEventDate } from '../utils/format.ts';
import { CATEGORY_THEME } from '../config/categoryTheme.ts';
import { EventImage } from '../components/EventImage.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useFavorites } from '../context/FavoritesContext.tsx';
import type { ToastMessage } from '../components/ToastBanner.tsx';

interface EventDetailPageProps {
  eventId: number;
  onNavigate: (route: AppRoute) => void;
  onToast: (toast: ToastMessage) => void;
}

export function EventDetailPage({ eventId, onNavigate, onToast }: EventDetailPageProps) {
  const { user } = useAuth();
  const { isFavorite, toggleFavorite } = useFavorites();
  const [event, setEvent] = useState<EventItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const loadEvent = () => {
    setLoading(true);
    apiGetEvent(eventId)
      .then((res) => {
        setEvent(res.event);
        setError('');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load event details.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadEvent();
  }, [eventId, user]);

  const handleRegister = async () => {
    if (!user) {
      onNavigate({ name: 'auth', mode: 'login', redirectEventId: eventId });
      return;
    }
    if (!event) return;

    setActionLoading(true);
    try {
      const res = await apiRegisterForEvent(event.id);
      setEvent({
        ...event,
        is_registered: true,
        registered_count: res.registered_count,
        seats_left: res.seats_left,
      });
      onToast({ type: 'success', text: res.message });
    } catch (err) {
      onToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Registration failed.',
      });
      loadEvent();
    } finally {
      setActionLoading(false);
    }
  };

  const handleUnregister = async () => {
    if (!event) return;
    setActionLoading(true);
    try {
      const res = await apiUnregisterFromEvent(event.id);
      setEvent({
        ...event,
        is_registered: false,
        registered_count: res.registered_count,
        seats_left: res.seats_left,
      });
      onToast({ type: 'success', text: res.message });
    } catch (err) {
      onToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel registration.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="animate-pulse space-y-6">
          <div className="h-4 w-32 bg-slate-200 rounded" />
          <div className="aspect-[16/8] bg-slate-200 rounded-xl" />
          <div className="h-8 w-2/3 bg-slate-200 rounded" />
          <div className="h-24 bg-slate-100 rounded" />
        </div>
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-slate-900">Event unavailable</h1>
        <p className="mt-2 text-sm text-slate-600">{error || 'This event could not be found.'}</p>
        <button
          type="button"
          onClick={() => onNavigate({ name: 'events', category: 'All' })}
          className="mt-6 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
        >
          Back to All Events
        </button>
      </div>
    );
  }

  const occupancyPct = Math.min(100, Math.round((event.registered_count / event.capacity) * 100));
  const isFull = event.seats_left === 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 lg:py-12">
      <button
        type="button"
        onClick={() => onNavigate({ name: 'events', category: 'All' })}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to events
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Event Column */}
        <div className="lg:col-span-8 space-y-6">
          <div className="aspect-[16/9] w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
            <EventImage
              src={event.image_url}
              alt={event.title}
              title={event.title}
              className="w-full h-full object-cover"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-500">
              {(() => {
                const catTheme = CATEGORY_THEME[event.category];
                const CatIcon = catTheme.icon;
                return (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold"
                    style={{ backgroundColor: catTheme.tint, color: catTheme.color }}
                  >
                    <CatIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {catTheme.label}
                  </span>
                );
              })()}
              <span aria-hidden="true">·</span>
              <span>Organized by {event.organizer}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-xs tabular-nums text-slate-600">
                {formatCountdownLabel(event.date)}
              </span>
            </div>

            <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
              {event.title}
            </h1>
          </div>

          <div className="pt-6 border-t border-slate-200">
            <h2 className="font-display text-lg font-semibold text-slate-900">About this event</h2>
            <p className="mt-3 text-base text-slate-700 leading-relaxed whitespace-pre-line">
              {event.description}
            </p>
          </div>
        </div>

        {/* Sticky Registration & Schedule Panel */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-6 lg:sticky lg:top-24">
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <Calendar className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
              <div>
                <p className="text-xs font-medium text-slate-500">Date</p>
                <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                  {formatEventDate(event.date)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Clock className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
              <div>
                <p className="text-xs font-medium text-slate-500">Time</p>
                <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                  {event.time}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
              <div>
                <p className="text-xs font-medium text-slate-500">Venue</p>
                <p className="text-sm font-semibold text-slate-900">{event.venue}</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Users className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
              <div className="flex-1">
                <p className="text-xs font-medium text-slate-500">Seat Availability</p>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                    {isFull ? '0 seats left' : `${event.seats_left} seats left`}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {event.registered_count} / {event.capacity} filled
                  </span>
                </div>
                <div className="mt-2 h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isFull
                        ? 'bg-red-600'
                        : occupancyPct >= 80
                          ? 'bg-amber-600'
                          : 'bg-blue-700'
                    }`}
                    style={{ width: `${occupancyPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="pt-5 border-t border-slate-200 space-y-3">
            {event.is_registered ? (
              <>
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  You are registered for this event
                </div>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={handleUnregister}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-red-700 bg-white border border-red-300 rounded-lg hover:bg-red-50 disabled:opacity-60 transition-colors"
                >
                  {actionLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Cancel Registration
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ name: 'dashboard' })}
                  className="w-full px-4 py-2 text-xs font-semibold text-slate-600 hover:text-blue-700 transition-colors"
                >
                  View in My Registrations
                </button>
              </>
            ) : isFull ? (
              <>
                <button
                  type="button"
                  disabled
                  className="w-full px-4 py-2.5 text-sm font-semibold text-slate-500 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed"
                >
                  Event Full
                </button>
                <p className="text-xs text-slate-500 leading-relaxed">
                  All {event.capacity} seats are currently booked. If a student cancels their seat,
                  registration reopens automatically.
                </p>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={handleRegister}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
                >
                  {actionLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {user ? 'Register for Event' : 'Sign In to Register'}
                </button>
                <p className="text-xs text-slate-500">
                  Free campus entry · Instant confirmation · Cancel anytime before the event.
                </p>
              </>
            )}

            {/* Star / Save to My Interests Button */}
            {(() => {
              const starred = isFavorite(event.id);
              return (
                <button
                  type="button"
                  aria-pressed={starred}
                  onClick={() => {
                    const nextStarred = toggleFavorite(event.id);
                    onToast({
                      type: 'success',
                      text: nextStarred
                        ? `Added "${event.title}" to My Interests.`
                        : `Removed "${event.title}" from My Interests.`,
                    });
                  }}
                  className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg border transition-colors ${
                    starred
                      ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Star
                    className={`w-4 h-4 shrink-0 ${
                      starred ? 'fill-amber-400 text-amber-500' : 'text-slate-500'
                    }`}
                    aria-hidden="true"
                  />
                  {starred ? 'Saved in My Interests' : 'Star to Save Interest'}
                </button>
              );
            })()}

            {user?.role === 'admin' && (
              <div className="pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onNavigate({ name: 'dashboard' })}
                  className="w-full px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors"
                >
                  Manage Event &amp; Roster in Admin Dashboard
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
