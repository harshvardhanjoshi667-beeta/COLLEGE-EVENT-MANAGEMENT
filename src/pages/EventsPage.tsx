import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  EVENT_CATEGORIES,
  type AppRoute,
  type EventCategory,
  type EventItem,
} from '../types/index.ts';
import { apiListEvents } from '../services/api.ts';
import { CATEGORY_THEME } from '../config/categoryTheme.ts';
import { EventCard } from '../components/EventCard.tsx';
import { useAuth } from '../context/AuthContext.tsx';

interface EventsPageProps {
  initialCategory?: EventCategory | 'All';
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  onCategoryChange?: (category: EventCategory | 'All') => void;
  onNavigate: (route: AppRoute) => void;
}

export function EventsPage({
  initialCategory = 'All',
  searchQuery,
  onSearchChange,
  onCategoryChange,
  onNavigate,
}: EventsPageProps) {
  const { user } = useAuth();
  const [internalSearch, setInternalSearch] = useState(searchQuery ?? '');
  const [category, setCategory] = useState<EventCategory | 'All'>(initialCategory);
  const [dateRange, setDateRange] = useState<'all' | 'week' | 'month'>('all');
  const [exactDate, setExactDate] = useState('');
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const search = searchQuery !== undefined ? searchQuery : internalSearch;
  const setSearch = (nextVal: string) => {
    setInternalSearch(nextVal);
    onSearchChange?.(nextVal);
  };

  useEffect(() => {
    if (searchQuery !== undefined) {
      setInternalSearch(searchQuery);
    }
  }, [searchQuery]);

  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);

  const handleSelectCategory = (nextCat: EventCategory | 'All') => {
    setCategory(nextCat);
    onCategoryChange?.(nextCat);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const timer = setTimeout(() => {
      apiListEvents({
        search: search.trim() || undefined,
        category,
        date: exactDate || undefined,
        dateRange: exactDate ? undefined : dateRange,
      })
        .then((res) => {
          if (!cancelled) {
            setEvents(res.events);
            setError('');
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Unable to load events.');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, category, dateRange, exactDate, user]);

  const hasActiveFilters =
    search.trim().length > 0 || category !== 'All' || dateRange !== 'all' || exactDate !== '';

  const resetFilters = () => {
    setSearch('');
    handleSelectCategory('All');
    setDateRange('all');
    setExactDate('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
      {/* Page Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-slate-200">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            Campus Events
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Search by title, club, or venue, and filter by category or date.
          </p>
        </div>
        <p className="text-sm font-mono tabular-nums text-slate-500">
          {loading ? 'Loading...' : `${events.length} ${events.length === 1 ? 'event' : 'events'} shown`}
        </p>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="mt-6 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Search Input */}
          <div className="lg:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search events, venues, or organizers..."
              aria-label="Search events"
              className="w-full pl-10 pr-9 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Date Range Selector */}
          <div className="lg:col-span-3">
            <select
              aria-label="Filter by timeframe"
              value={exactDate ? 'custom' : dateRange}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'all' || val === 'week' || val === 'month') {
                  setExactDate('');
                  setDateRange(val);
                }
              }}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
            >
              <option value="all">All upcoming dates</option>
              <option value="week">Next 7 days</option>
              <option value="month">Next 30 days</option>
              {exactDate && <option value="custom">Exact date: {exactDate}</option>}
            </select>
          </div>

          {/* Exact Date Input */}
          <div className="lg:col-span-3">
            <input
              type="date"
              aria-label="Filter by exact date"
              value={exactDate}
              onChange={(e) => {
                setExactDate(e.target.value);
                if (e.target.value) setDateRange('all');
              }}
              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
            />
          </div>
        </div>

        {/* Category Segmented Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div
            role="tablist"
            aria-label="Event categories"
            className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            {(['All', ...EVENT_CATEGORIES] as const).map((cat) => {
              const active = category === cat;
              const theme = cat === 'All' ? null : CATEGORY_THEME[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectCategory(cat)}
                  style={
                    active && theme
                      ? { backgroundColor: theme.tint, color: theme.color }
                      : undefined
                  }
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? theme
                        ? 'shadow-xs'
                        : 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {theme && (
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: theme.color }}
                    />
                  )}
                  {cat}
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="mt-6 px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Results Grid */}
      {loading ? (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[0, 1, 2, 3, 4, 5].map((i) => (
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
      ) : events.length === 0 ? (
        <div className="mt-8 py-16 text-center bg-white border border-slate-200 rounded-xl px-4">
          <p className="font-display text-lg font-semibold text-slate-900">
            No matching events found
          </p>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            Try clearing your search term or switching back to all categories and dates.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-5 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
            >
              Clear All Filters
            </button>
          )}
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {events.map((event) => (
            <EventCard
              key={event.id}
              event={event}
              onSelect={(eventId) => onNavigate({ name: 'event-detail', eventId })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
