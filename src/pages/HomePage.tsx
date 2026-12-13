import { useEffect, useRef, useState } from 'react';
import { ArrowRight, MapPin } from 'lucide-react';
import { type AppRoute, type EventCategory, type EventItem } from '../types/index.ts';
import { apiListEvents } from '../services/api.ts';
import { heroCampus } from '../config/images.ts';
import { EventCard } from '../components/EventCard.tsx';
import { EventCalendar } from '../components/EventCalendar.tsx';
import { HomeStatsStrip } from '../components/HomeStatsStrip.tsx';
import { ExploreCategoriesSection } from '../components/ExploreCategoriesSection.tsx';
import { useAuth } from '../context/AuthContext.tsx';

interface HomePageProps {
  selectedCategory?: EventCategory | 'All';
  onSelectCategory?: (category: EventCategory | 'All') => void;
  onNavigate: (route: AppRoute) => void;
}

export function HomePage({
  selectedCategory = 'All',
  onSelectCategory,
  onNavigate,
}: HomePageProps) {
  const { user } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const heroImgRef = useRef<HTMLImageElement | null>(null);
  const [heroLoaded, setHeroLoaded] = useState(false);
  const [heroZoomReady, setHeroZoomReady] = useState(false);
  const [heroError, setHeroError] = useState(false);

  // Trigger smooth 1.05 -> 1.0 zoom settle even when the hero image loads from browser cache
  useEffect(() => {
    if (heroImgRef.current?.complete && heroImgRef.current.naturalWidth > 0) {
      setHeroLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!heroLoaded) return;
    const raf = window.requestAnimationFrame(() => {
      setHeroZoomReady(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [heroLoaded]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiListEvents()
      .then((res) => {
        if (!cancelled) {
          setEvents(res.events);
          setError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load upcoming events.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const upcomingEvents = events.slice(0, 3);
  const totalSeatsLeft = events.reduce((acc, ev) => acc + ev.seats_left, 0);
  const totalRegistrations = events.reduce((acc, ev) => acc + ev.registered_count, 0);
  const uniqueOrganizers = new Set(events.map((ev) => ev.organizer)).size;

  const countByCategory = (cat: EventCategory) =>
    events.filter((ev) => ev.category === cat).length;

  return (
    <div className="bg-slate-50">
      {/* Hero Section: Balanced 2-Column Split */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-semibold text-blue-700">
                Campus Event
              </p>
              <h1 className="mt-3 font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] text-balance">
                Discover and reserve your seat at campus events.
              </h1>
              <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-xl">
                Browse upcoming hackathons, cultural showcases, inter-department tournaments, and
                faculty-led workshops. Track your registrations in one place with live seat counts.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onNavigate({ name: 'events', category: 'All' })}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors duration-150 whitespace-nowrap"
                >
                  Browse Upcoming Events
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(user ? { name: 'dashboard' } : { name: 'auth', mode: 'signup' })
                  }
                  className="px-4 py-3 text-sm font-semibold text-slate-700 hover:text-blue-700 transition-colors whitespace-nowrap"
                >
                  {user ? 'Open My Dashboard' : 'Create Student Account'}
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 w-full min-w-0">
              <div className="relative w-full aspect-[16/10] lg:aspect-[4/3] rounded-3xl overflow-hidden shadow-md border border-slate-200 bg-slate-100">
                {/* Skeleton placeholder while hero image loads */}
                {!heroLoaded && !heroError && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-slate-200 animate-pulse"
                  />
                )}

                {heroError ? (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-slate-100 to-blue-50">
                    <MapPin className="w-7 h-7 text-blue-700 mb-2" aria-hidden="true" />
                    <p className="font-display text-sm font-semibold text-slate-800">
                      LNCT Campus, Bhopal
                    </p>
                  </div>
                ) : (
                  <img
                    ref={heroImgRef}
                    src={heroCampus.src}
                    alt={heroCampus.alt}
                    loading="eager"
                    fetchPriority="high"
                    referrerPolicy="no-referrer"
                    onLoad={() => setHeroLoaded(true)}
                    onError={() => setHeroError(true)}
                    className={`w-full h-full object-cover object-[center_40%] transition-[transform,opacity] duration-[1200ms] ease-out motion-reduce:transition-none motion-reduce:scale-100 ${
                      heroLoaded
                        ? heroZoomReady
                          ? 'opacity-100 scale-100'
                          : 'opacity-100 scale-105'
                        : 'opacity-0 scale-105'
                    }`}
                  />
                )}

                {/* Bottom readability gradient overlay */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[rgba(15,23,42,0.45)] via-transparent to-transparent"
                />

                {/* Bottom-left glass location badge */}
                <div className="absolute bottom-4 left-4 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/80 backdrop-blur-md border border-white/60 shadow-sm text-xs font-semibold text-slate-900">
                  <MapPin className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>LNCT Campus, Bhopal</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Redesigned 4-Column Campus Stats Strip */}
      <HomeStatsStrip
        scheduledEvents={events.length}
        openSeats={totalSeatsLeft}
        bookedSeats={totalRegistrations}
        activeClubs={uniqueOrganizers}
        loading={loading}
      />

      {/* Categories Section */}
      <ExploreCategoriesSection
        loading={loading}
        countByCategory={countByCategory}
        onSelectCategory={(category) => {
          onSelectCategory?.(category);
          onNavigate({ name: 'events', category });
        }}
      />

      {/* Interactive Monthly Event Calendar */}
      <EventCalendar
        events={events}
        loading={loading}
        isSignedIn={Boolean(user)}
        initialCategory={selectedCategory}
        onCategoryChange={onSelectCategory}
        onSelectEvent={(eventId) => onNavigate({ name: 'event-detail', eventId })}
        onBrowseAll={() => onNavigate({ name: 'events', category: selectedCategory })}
      />

      {/* Upcoming Events Highlight */}
      <section className="bg-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Upcoming events
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Next sessions on the university calendar with instant registration.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate({ name: 'events', category: 'All' })}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
            >
              View all events
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <div className="mt-6 px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          )}

          {loading ? (
            <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
                >
                  <div className="aspect-[4/3] bg-slate-200" />
                  <div className="p-5 space-y-3">
                    <div className="h-3 bg-slate-200 rounded w-1/2" />
                    <div className="h-5 bg-slate-200 rounded w-4/5" />
                    <div className="h-4 bg-slate-100 rounded w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : upcomingEvents.length === 0 ? (
            <div className="mt-8 py-12 text-center border border-slate-200 rounded-xl bg-slate-50">
              <p className="text-sm font-medium text-slate-900">No upcoming events scheduled yet.</p>
              <p className="mt-1 text-sm text-slate-600">
                Check back soon or log in as an organizer to publish the first event.
              </p>
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
              {upcomingEvents.map((event) => (
                <EventCard
                  key={event.id}
                  event={event}
                  onSelect={(eventId) => onNavigate({ name: 'event-detail', eventId })}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="bg-slate-50 border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500">
          <div className="font-display font-semibold text-slate-800">
            CampusPulse · College Event Management System
          </div>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onNavigate({ name: 'events', category: 'All' })}
              className="hover:text-slate-900 transition-colors"
            >
              All Events
            </button>
            <button
              type="button"
              onClick={() =>
                onNavigate(user ? { name: 'dashboard' } : { name: 'auth', mode: 'login' })
              }
              className="hover:text-slate-900 transition-colors"
            >
              {user?.role === 'admin' ? 'Organizer Console' : 'Student Portal'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
