import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Calendar, MapPin, Menu, Search, X } from 'lucide-react';
import type { AppRoute, EventItem } from '../types/index.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { apiListEvents } from '../services/api.ts';
import { CATEGORY_THEME } from '../config/categoryTheme.ts';
import { formatEventDate } from '../utils/format.ts';

interface NavbarProps {
  currentRoute: AppRoute;
  searchQuery: string;
  dataVersion?: number;
  onSearchChange: (query: string) => void;
  onNavigate: (route: AppRoute) => void;
  onLogout: () => void;
}

export function Navbar({
  currentRoute,
  searchQuery,
  dataVersion = 0,
  onSearchChange,
  onNavigate,
  onLogout,
}: NavbarProps) {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [eventsCache, setEventsCache] = useState<EventItem[]>([]);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [loadingEvents, setLoadingEvents] = useState(false);

  const desktopSearchRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchRef = useRef<HTMLDivElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);

  // Refresh cached events when voice assistant or admin updates data
  useEffect(() => {
    if (!eventsLoaded) return;
    let cancelled = false;
    apiListEvents()
      .then((res) => {
        if (!cancelled) setEventsCache(res.events);
      })
      .catch(() => {
        // Ignore silent background refresh errors
      });
    return () => {
      cancelled = true;
    };
  }, [dataVersion, user, eventsLoaded]);

  const ensureEventsLoaded = () => {
    if (eventsLoaded || loadingEvents) return;
    setLoadingEvents(true);
    apiListEvents()
      .then((res) => {
        setEventsCache(res.events);
        setEventsLoaded(true);
      })
      .catch(() => {
        // Non-blocking: user can still submit Enter to filter on Events page
      })
      .finally(() => {
        setLoadingEvents(false);
      });
  };

  // Focus mobile search input when opened
  useEffect(() => {
    if (mobileSearchOpen) {
      ensureEventsLoaded();
      mobileInputRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  // Close live results dropdown on outside click or Escape
  useEffect(() => {
    if (!dropdownOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = desktopSearchRef.current?.contains(target);
      const inMobile = mobileSearchRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen]);

  // Real-time keyword filtering across title, category, venue, organizer, and description
  const trimmedQuery = searchQuery.trim();
  const matchingEvents = useMemo(() => {
    if (!trimmedQuery) return [];
    const tokens = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean);
    return eventsCache.filter((ev) => {
      const haystack = `${ev.title} ${ev.category} ${ev.venue} ${ev.organizer} ${ev.description}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [eventsCache, trimmedQuery]);

  const navigateAndClose = (route: AppRoute) => {
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
    setDropdownOpen(false);
    onNavigate(route);
  };

  const handleSearchInputChange = (value: string) => {
    ensureEventsLoaded();
    onSearchChange(value);
    setDropdownOpen(value.trim().length > 0);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDropdownOpen(false);
    setMobileSearchOpen(false);
    setMobileMenuOpen(false);
    onNavigate({ name: 'events', category: 'All' });
  };

  const handleSelectResult = (eventId: number) => {
    setDropdownOpen(false);
    setMobileSearchOpen(false);
    setMobileMenuOpen(false);
    onNavigate({ name: 'event-detail', eventId });
  };

  const navLinkClass = (active: boolean) =>
    `text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 py-1 border-b-2 ${
      active
        ? 'text-blue-700 border-blue-700'
        : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
    }`;

  const renderLiveResultsDropdown = () => {
    if (!dropdownOpen || !trimmedQuery) return null;

    return (
      <div
        role="listbox"
        aria-label="Matching campus events"
        className="absolute right-0 left-0 md:left-auto top-full mt-2 md:w-96 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-50"
      >
        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>
            {loadingEvents
              ? 'Searching events...'
              : `${matchingEvents.length} ${matchingEvents.length === 1 ? 'event' : 'events'} found`}
          </span>
          {matchingEvents.length > 0 && (
            <button
              type="button"
              onClick={() => navigateAndClose({ name: 'events', category: 'All' })}
              className="font-semibold text-blue-700 hover:text-blue-900"
            >
              View all
            </button>
          )}
        </div>

        {loadingEvents ? (
          <div className="p-4 text-xs text-slate-500">Loading campus events...</div>
        ) : matchingEvents.length === 0 ? (
          <div className="p-5 text-center">
            <p className="text-sm font-semibold text-slate-900">No matching events</p>
            <p className="mt-1 text-xs text-slate-500">
              Try another keyword like &ldquo;hackathon&rdquo;, &ldquo;music&rdquo;, or a venue name.
            </p>
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {matchingEvents.slice(0, 5).map((ev) => {
              const catTheme = CATEGORY_THEME[ev.category];
              return (
                <button
                  key={ev.id}
                  type="button"
                  role="option"
                  onClick={() => handleSelectResult(ev.id)}
                  className="w-full px-3.5 py-3 text-left hover:bg-slate-50 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold"
                        style={{ backgroundColor: catTheme.tint, color: catTheme.color }}
                      >
                        {catTheme.label}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-500">
                        <Calendar className="w-3 h-3 shrink-0" aria-hidden="true" />
                        {formatEventDate(ev.date)}
                      </span>
                    </div>
                    <p className="font-display text-sm font-semibold text-slate-900 truncate">
                      {ev.title}
                    </p>
                    <p className="text-xs text-slate-500 flex items-center gap-1 truncate">
                      <MapPin className="w-3 h-3 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="truncate">{ev.venue}</span>
                    </p>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}

        {matchingEvents.length > 5 && (
          <button
            type="button"
            onClick={() => navigateAndClose({ name: 'events', category: 'All' })}
            className="w-full px-3.5 py-2.5 text-xs font-semibold text-blue-700 bg-slate-50 hover:bg-blue-50 border-t border-slate-200 transition-colors text-center"
          >
            See all {matchingEvents.length} results for &ldquo;{trimmedQuery}&rdquo;
          </button>
        )}
      </div>
    );
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 lg:gap-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => navigateAndClose({ name: 'home' })}
          className="font-display text-lg font-bold tracking-tight text-slate-900 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
        >
          CampusPulse
        </button>

        {/* Zone 2: Clean Single-Line Navigation Links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-5 lg:gap-7">
          <button
            type="button"
            onClick={() => navigateAndClose({ name: 'home' })}
            className={navLinkClass(currentRoute.name === 'home')}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => navigateAndClose({ name: 'events', category: 'All' })}
            className={navLinkClass(
              currentRoute.name === 'events' || currentRoute.name === 'event-detail'
            )}
          >
            Events
          </button>
          <button
            type="button"
            onClick={() =>
              navigateAndClose(user ? { name: 'dashboard' } : { name: 'auth', mode: 'login' })
            }
            className={navLinkClass(currentRoute.name === 'dashboard')}
          >
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => navigateAndClose({ name: 'admin-portal' })}
            className={navLinkClass(currentRoute.name === 'admin-portal')}
          >
            Admin Portal
          </button>
        </nav>

        {/* Zone 3: Real-Time Event Search Bar + Primary Auth Action (Desktop) */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          <div ref={desktopSearchRef} className="relative w-48 lg:w-64">
            <form onSubmit={handleSearchSubmit} role="search">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => {
                  ensureEventsLoaded();
                  if (trimmedQuery) setDropdownOpen(true);
                }}
                onChange={(e) => handleSearchInputChange(e.target.value)}
                placeholder="Search events..."
                aria-label="Search campus events by keyword"
                className="w-full pl-9 pr-8 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 transition-colors [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    onSearchChange('');
                    setDropdownOpen(false);
                  }}
                  aria-label="Clear search query"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </form>
            {renderLiveResultsDropdown()}
          </div>

          {user ? (
            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Log Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigateAndClose({ name: 'auth', mode: 'login' })}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Sign In
            </button>
          )}
        </div>

        {/* Mobile Search & Menu Controls */}
        <div className="md:hidden flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setMobileSearchOpen((prev) => !prev);
            }}
            aria-label={mobileSearchOpen ? 'Close search bar' : 'Search events'}
            aria-expanded={mobileSearchOpen}
            className={`p-2.5 rounded-lg transition-colors ${
              mobileSearchOpen || trimmedQuery
                ? 'text-blue-700 bg-blue-50'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Search className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSearchOpen(false);
              setMobileMenuOpen((prev) => !prev);
            }}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="p-2.5 text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Expandable Mobile Real-Time Search Bar */}
      {mobileSearchOpen && (
        <div
          ref={mobileSearchRef}
          className="md:hidden border-t border-slate-200 bg-white px-4 py-3 relative"
        >
          <form onSubmit={handleSearchSubmit} role="search" className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={mobileInputRef}
              type="search"
              value={searchQuery}
              onFocus={() => {
                ensureEventsLoaded();
                if (trimmedQuery) setDropdownOpen(true);
              }}
              onChange={(e) => handleSearchInputChange(e.target.value)}
              placeholder="Search events, venues, or clubs..."
              aria-label="Search campus events by keyword"
              className="w-full pl-9 pr-9 py-2 text-sm text-slate-900 placeholder:text-slate-400 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setDropdownOpen(false);
                }}
                aria-label="Clear search query"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </form>
          {renderLiveResultsDropdown()}
        </div>
      )}

      {/* Responsive Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2">
          <button
            type="button"
            onClick={() => navigateAndClose({ name: 'home' })}
            className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
              currentRoute.name === 'home'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => navigateAndClose({ name: 'events', category: 'All' })}
            className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
              currentRoute.name === 'events' || currentRoute.name === 'event-detail'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            Events
          </button>
          <button
            type="button"
            onClick={() =>
              navigateAndClose(user ? { name: 'dashboard' } : { name: 'auth', mode: 'login' })
            }
            className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
              currentRoute.name === 'dashboard'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => navigateAndClose({ name: 'admin-portal' })}
            className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
              currentRoute.name === 'admin-portal'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            Admin Portal
          </button>
          <div className="pt-2 border-t border-slate-200">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLogout();
                }}
                className="w-full px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Log Out ({user.name})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigateAndClose({ name: 'auth', mode: 'login' })}
                className="w-full px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
