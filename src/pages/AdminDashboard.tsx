import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Users,
  Pencil,
  Trash2,
  Loader2,
  Search,
  Download,
  RefreshCw,
} from 'lucide-react';
import {
  EVENT_CATEGORIES,
  type AdminRegistrationRecord,
  type AdminStats,
  type AdminUserRecord,
  type AppRoute,
  type EventFormData,
  type EventItem,
} from '../types/index.ts';
import {
  apiCreateEvent,
  apiDeleteAdminRegistration,
  apiDeleteEvent,
  apiGetAdminRegistrations,
  apiGetAdminStats,
  apiGetAdminUsers,
  apiGetEventAttendees,
  apiListEvents,
  apiUpdateEvent,
} from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { formatEventDate, formatTimestamp } from '../utils/format.ts';
import { CATEGORY_THEME } from '../config/categoryTheme.ts';
import { EventFormModal } from '../components/EventFormModal.tsx';
import { AttendeesModal } from '../components/AttendeesModal.tsx';
import { AdminAnalyticsCharts } from '../components/AdminAnalyticsCharts.tsx';
import { AdminCheckInTab } from '../components/AdminCheckInTab.tsx';
import type { ToastMessage } from '../components/ToastBanner.tsx';

interface AdminDashboardProps {
  onNavigate: (route: AppRoute) => void;
  onToast: (toast: ToastMessage) => void;
}

type AdminTab = 'registrations' | 'checkin' | 'events' | 'users';

function isWithinLast24Hours(sqliteTimestamp: string): boolean {
  const parsed = new Date(
    sqliteTimestamp.includes('T') ? sqliteTimestamp : `${sqliteTimestamp.replace(' ', 'T')}Z`
  );
  if (Number.isNaN(parsed.getTime())) return false;
  return Date.now() - parsed.getTime() <= 24 * 60 * 60 * 1000;
}

function sanitizeCsvCell(value: string | number): string {
  const str = String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function slugifyFilename(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'event'
  );
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const csv = [headers, ...rows]
    .map((line) => line.map((cell) => sanitizeCsvCell(cell)).join(','))
    .join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function AdminDashboard({ onNavigate, onToast }: AdminDashboardProps) {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('registrations');
  const [events, setEvents] = useState<EventItem[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [registrations, setRegistrations] = useState<AdminRegistrationRecord[]>([]);
  const [usersList, setUsersList] = useState<AdminUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Filters for All Registrations tab
  const [regSearch, setRegSearch] = useState('');
  const [regCategory, setRegCategory] = useState<string>('All');
  const [regEventId, setRegEventId] = useState<string>('all');

  // Filter & export controls for Events Management tab
  const [eventSearch, setEventSearch] = useState('');
  const [exportSelectedEventId, setExportSelectedEventId] = useState<string>('');
  const [exportingEventId, setExportingEventId] = useState<number | null>(null);

  // Filter for Users tab
  const [userSearch, setUserSearch] = useState('');

  // Modals & confirmations
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [attendeesEventId, setAttendeesEventId] = useState<number | null>(null);
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<number | null>(null);
  const [deletingEventId, setDeletingEventId] = useState<number | null>(null);
  const [confirmRemoveRegId, setConfirmRemoveRegId] = useState<number | null>(null);
  const [removingRegId, setRemovingRegId] = useState<number | null>(null);

  const loadAllAdminData = async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const [eventsRes, statsRes, regsRes, usersRes] = await Promise.all([
        apiListEvents(),
        apiGetAdminStats(),
        apiGetAdminRegistrations(),
        apiGetAdminUsers(),
      ]);
      setEvents(eventsRes.events);
      setStats(statsRes);
      setRegistrations(regsRes.registrations);
      setUsersList(usersRes.users);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Admin Portal data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadAllAdminData();
  }, []);

  // Client-filtered registrations for instant responsiveness
  const filteredRegistrations = useMemo(() => {
    const q = regSearch.trim().toLowerCase();
    return registrations.filter((reg) => {
      if (regCategory !== 'All' && reg.event_category !== regCategory) return false;
      if (regEventId !== 'all' && String(reg.event_id) !== regEventId) return false;
      if (q) {
        const haystack = [
          reg.student_name,
          reg.student_email,
          reg.student_department,
          reg.student_year,
          reg.event_title,
          reg.event_venue,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [registrations, regSearch, regCategory, regEventId]);

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    if (!q) return events;
    return events.filter((ev) =>
      [ev.title, ev.category, ev.venue, ev.organizer, ev.date].join(' ').toLowerCase().includes(q)
    );
  }, [events, eventSearch]);

  useEffect(() => {
    if (events.length === 0) {
      setExportSelectedEventId('');
      return;
    }
    const stillExists = events.some((ev) => String(ev.id) === exportSelectedEventId);
    if (!stillExists) {
      setExportSelectedEventId(String(events[0].id));
    }
  }, [events, exportSelectedEventId]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return usersList;
    return usersList.filter((u) =>
      [u.name, u.email, u.department, u.year, u.role].join(' ').toLowerCase().includes(q)
    );
  }, [usersList, userSearch]);

  const utilizationPct =
    stats && stats.totalCapacity > 0
      ? Math.round((stats.totalRegistrations / stats.totalCapacity) * 100)
      : 0;

  const handleOpenCreate = () => {
    setEditingEvent(null);
    setFormModalOpen(true);
  };

  const handleOpenEdit = (event: EventItem) => {
    setEditingEvent(event);
    setFormModalOpen(true);
  };

  const handleSaveEvent = async (data: EventFormData) => {
    if (editingEvent) {
      await apiUpdateEvent(editingEvent.id, data);
      onToast({ type: 'success', text: `Updated "${data.title}".` });
    } else {
      await apiCreateEvent(data);
      onToast({ type: 'success', text: `Published new event "${data.title}".` });
    }
    await loadAllAdminData(true);
  };

  const handleDeleteEvent = async (eventId: number, title: string) => {
    setDeletingEventId(eventId);
    try {
      await apiDeleteEvent(eventId);
      setConfirmDeleteEventId(null);
      onToast({ type: 'success', text: `Deleted "${title}".` });
      await loadAllAdminData(true);
    } catch (err) {
      onToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete event.',
      });
    } finally {
      setDeletingEventId(null);
    }
  };

  const handleRemoveRegistration = async (registrationId: number, studentName: string) => {
    setRemovingRegId(registrationId);
    try {
      await apiDeleteAdminRegistration(registrationId);
      setConfirmRemoveRegId(null);
      onToast({
        type: 'success',
        text: `Removed registration for ${studentName}.`,
      });
      await loadAllAdminData(true);
    } catch (err) {
      onToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove registration.',
      });
    } finally {
      setRemovingRegId(null);
    }
  };

  const handleExportRegistrationsCsv = () => {
    if (filteredRegistrations.length === 0) return;
    downloadCsvFile(
      'campuspulse-all-registrations.csv',
      [
        'Registration ID',
        'Student Name',
        'Student Email',
        'Department',
        'Year',
        'Event Title',
        'Category',
        'Event Date',
        'Event Time',
        'Venue',
        'Registered At',
      ],
      filteredRegistrations.map((r) => [
        r.registration_id,
        r.student_name,
        r.student_email,
        r.student_department || 'Not specified',
        r.student_year || 'Not specified',
        r.event_title,
        r.event_category,
        r.event_date,
        r.event_time,
        r.event_venue,
        formatTimestamp(r.registered_at),
      ])
    );
  };

  const handleExportUsersCsv = () => {
    if (filteredUsers.length === 0) return;
    downloadCsvFile(
      'campuspulse-registered-users.csv',
      ['User ID', 'Name', 'Email', 'Role', 'Department', 'Year', 'Events Registered', 'Joined'],
      filteredUsers.map((u) => [
        u.id,
        u.name,
        u.email,
        u.role,
        u.department || 'Not specified',
        u.year || 'Not specified',
        u.registration_count,
        formatTimestamp(u.created_at),
      ])
    );
  };

  const handleExportEventAttendeesCsv = async (eventId: number) => {
    if (!eventId || exportingEventId !== null) return;
    setExportingEventId(eventId);
    try {
      const { event, attendees } = await apiGetEventAttendees(eventId);
      if (attendees.length === 0) {
        onToast({
          type: 'error',
          text: `No registered participants found for "${event.title}" yet.`,
        });
        return;
      }

      downloadCsvFile(
        `${slugifyFilename(event.title)}-attendees.csv`,
        [
          'Registration ID',
          'Student Name',
          'Email',
          'Department',
          'Academic Year',
          'Event Title',
          'Event Date',
          'Venue',
          'Registered At',
        ],
        attendees.map((a) => [
          a.registration_id,
          a.name,
          a.email,
          a.department || 'Not specified',
          a.year || 'Not specified',
          event.title,
          event.date,
          event.venue,
          formatTimestamp(a.registered_at),
        ])
      );

      onToast({
        type: 'success',
        text: `Exported ${attendees.length} participant${attendees.length === 1 ? '' : 's'} for "${event.title}".`,
      });
    } catch (err) {
      onToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to export attendee list.',
      });
    } finally {
      setExportingEventId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-slate-200">
        <div>
          <p className="text-sm font-semibold text-blue-700">Admin Portal</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900">
            Registrations &amp; Event Administration
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Signed in as <span className="font-medium text-slate-900">{user?.email}</span> · Full
            access to all student registrations, new accounts, and campus events.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadAllAdminData(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-700' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create New Event
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Registrations</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-blue-700">
            {loading || !stats ? '—' : stats.totalRegistrations}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-slate-500">
            {loading || !stats ? '' : `${stats.newRegistrations24h} new in last 24h`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Registered Students</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-slate-900">
            {loading || !stats ? '—' : stats.totalStudents}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-slate-500">
            {loading || !stats ? '' : `${stats.newUsers24h} new sign-ups (24h)`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Events</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-slate-900">
            {loading || !stats ? '—' : stats.totalEvents}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-slate-500">
            {loading || !stats ? '' : `${stats.upcomingEvents} upcoming`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Seat Utilization</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-slate-900">
            {loading || !stats ? '—' : `${utilizationPct}%`}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-slate-500">
            {loading || !stats
              ? ''
              : `${stats.totalRegistrations} / ${stats.totalCapacity} total seats`}
          </p>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Recharts Analytics: Monthly Sign-Up Trends & Event Popularity */}
      <AdminAnalyticsCharts
        stats={stats}
        loading={loading}
        onSelectEvent={(eventId) => setAttendeesEventId(eventId)}
      />

      {/* Segmented Workspace Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Admin Portal sections"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'registrations'}
            onClick={() => setActiveTab('registrations')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'registrations'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Registrations ({registrations.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'checkin'}
            onClick={() => setActiveTab('checkin')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'checkin'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Check-In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'events'}
            onClick={() => setActiveTab('events')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'events'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Events Management ({events.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'users'}
            onClick={() => setActiveTab('users')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'users'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Registered Users ({usersList.length})
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB: ORGANIZER QR CHECK-IN & LIVE ATTENDANCE                      */}
      {/* ================================================================= */}
      {activeTab === 'checkin' && (
        <AdminCheckInTab
          events={events}
          onAttendanceChanged={() => void loadAllAdminData(true)}
        />
      )}

      {/* ================================================================= */}
      {/* TAB 1: ALL REGISTRATIONS (NEWEST FIRST)                           */}
      {/* ================================================================= */}
      {activeTab === 'registrations' && (
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={regSearch}
                onChange={(e) => setRegSearch(e.target.value)}
                placeholder="Search by student name, email, department, or event..."
                aria-label="Search all registrations"
                className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Filter registrations by event"
                value={regEventId}
                onChange={(e) => setRegEventId(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600 max-w-[230px]"
              >
                <option value="all">All events</option>
                {events.map((ev) => (
                  <option key={ev.id} value={String(ev.id)}>
                    {ev.title}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter registrations by category"
                value={regCategory}
                onChange={(e) => setRegCategory(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600"
              >
                <option value="All">All categories</option>
                {EVENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={filteredRegistrations.length === 0}
                onClick={handleExportRegistrationsCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              Loading all registrations...
            </div>
          ) : filteredRegistrations.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <p className="font-display text-lg font-semibold text-slate-900">
                No matching registrations
              </p>
              <p className="mt-1 text-sm text-slate-600">
                Student event registrations appear here in real time, newest first.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-5">Student</th>
                      <th className="py-3 px-5">Department &amp; Year</th>
                      <th className="py-3 px-5">Event</th>
                      <th className="py-3 px-5">Event Date</th>
                      <th className="py-3 px-5 text-right">Registered On</th>
                      <th className="py-3 px-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredRegistrations.map((reg) => {
                      const isNew = isWithinLast24Hours(reg.registered_at);
                      const isConfirming = confirmRemoveRegId === reg.registration_id;
                      const isRemoving = removingRegId === reg.registration_id;

                      return (
                        <tr key={reg.registration_id} className="hover:bg-slate-50/60">
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-900">{reg.student_name}</span>
                              {isNew && (
                                <span className="text-[11px] font-semibold text-blue-700">New</span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">{reg.student_email}</div>
                          </td>
                          <td className="py-3.5 px-5 text-xs text-slate-600">
                            <div>{reg.student_department || '—'}</div>
                            <div className="text-slate-400 mt-0.5">{reg.student_year || '—'}</div>
                          </td>
                          <td className="py-3.5 px-5">
                            <button
                              type="button"
                              onClick={() =>
                                onNavigate({ name: 'event-detail', eventId: reg.event_id })
                              }
                              className="font-medium text-slate-900 hover:text-blue-700 text-left"
                            >
                              {reg.event_title}
                            </button>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-1">
                              <span
                                className="inline-flex items-center px-2 py-0.5 rounded-full font-semibold"
                                style={{
                                  backgroundColor: CATEGORY_THEME[reg.event_category].tint,
                                  color: CATEGORY_THEME[reg.event_category].color,
                                }}
                              >
                                {CATEGORY_THEME[reg.event_category].label}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{reg.event_venue}</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-5 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                            <div>{formatEventDate(reg.event_date)}</div>
                            <div className="text-slate-500 mt-0.5">{reg.event_time}</div>
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                            {formatTimestamp(reg.registered_at)}
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            {isConfirming ? (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isRemoving}
                                  onClick={() =>
                                    handleRemoveRegistration(reg.registration_id, reg.student_name)
                                  }
                                  className="px-2.5 py-1 text-xs font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 disabled:opacity-60"
                                >
                                  {isRemoving ? 'Removing...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isRemoving}
                                  onClick={() => setConfirmRemoveRegId(null)}
                                  className="text-xs font-medium text-slate-600 hover:text-slate-900"
                                >
                                  Keep
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveRegId(reg.registration_id)}
                                className="text-xs font-semibold text-red-700 hover:text-red-900"
                              >
                                Remove
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 2: EVENTS MANAGEMENT & CREATE NEW                             */}
      {/* ================================================================= */}
      {activeTab === 'events' && (
        <section className="space-y-4">
          {!loading && events.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={eventSearch}
                  onChange={(e) => setEventSearch(e.target.value)}
                  placeholder="Search events by title, category, venue, or organizer..."
                  aria-label="Search managed events"
                  className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Select event to export attendee list"
                  value={exportSelectedEventId}
                  onChange={(e) => setExportSelectedEventId(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600 max-w-[260px]"
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={String(ev.id)}>
                      {ev.title} ({ev.registered_count})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={!exportSelectedEventId || exportingEventId !== null}
                  onClick={() => void handleExportEventAttendeesCsv(Number(exportSelectedEventId))}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {exportingEventId !== null &&
                  String(exportingEventId) === exportSelectedEventId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  Export Attendee List
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              Loading events...
            </div>
          ) : events.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <p className="font-display text-lg font-semibold text-slate-900">No events yet</p>
              <p className="mt-1 text-sm text-slate-600">
                Publish your first college event so students can start registering.
              </p>
              <button
                type="button"
                onClick={handleOpenCreate}
                className="mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
              >
                Create First Event
              </button>
            </div>
          ) : filteredEvents.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <p className="font-display text-lg font-semibold text-slate-900">No matching events</p>
              <p className="mt-1 text-sm text-slate-600">Try clearing your search query.</p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-5">Event</th>
                      <th className="py-3 px-5">Schedule</th>
                      <th className="py-3 px-5">Venue</th>
                      <th className="py-3 px-5 text-right">Seats Filled</th>
                      <th className="py-3 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredEvents.map((event) => {
                      const isFull = event.seats_left === 0;
                      const isConfirmingDelete = confirmDeleteEventId === event.id;
                      const isDeleting = deletingEventId === event.id;
                      const isExporting = exportingEventId === event.id;

                      return (
                        <tr key={event.id} className="hover:bg-slate-50/60">
                          <td className="py-4 px-5">
                            <button
                              type="button"
                              onClick={() => onNavigate({ name: 'event-detail', eventId: event.id })}
                              className="font-semibold text-slate-900 hover:text-blue-700 text-left"
                            >
                              {event.title}
                            </button>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              <span
                                className="inline-flex items-center px-2 py-0.5 rounded-full font-semibold"
                                style={{
                                  backgroundColor: CATEGORY_THEME[event.category].tint,
                                  color: CATEGORY_THEME[event.category].color,
                                }}
                              >
                                {CATEGORY_THEME[event.category].label}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{event.organizer}</span>
                            </div>
                          </td>
                          <td className="py-4 px-5 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                            <div>{formatEventDate(event.date)}</div>
                            <div className="text-slate-500 mt-0.5">{event.time}</div>
                          </td>
                          <td className="py-4 px-5 text-slate-600">{event.venue}</td>
                          <td className="py-4 px-5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            <span className={isFull ? 'font-semibold text-red-700' : 'text-slate-800'}>
                              {event.registered_count} / {event.capacity}
                            </span>
                            <div className="text-slate-500 mt-0.5">
                              {isFull ? 'Full' : `${event.seats_left} left`}
                            </div>
                          </td>
                          <td className="py-4 px-5 text-right whitespace-nowrap">
                            {isConfirmingDelete ? (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => handleDeleteEvent(event.id, event.title)}
                                  className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 disabled:opacity-60"
                                >
                                  {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteEventId(null)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setAttendeesEventId(event.id)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap"
                                >
                                  <Users className="w-3.5 h-3.5" />
                                  Roster ({event.registered_count})
                                </button>
                                <button
                                  type="button"
                                  disabled={event.registered_count === 0 || exportingEventId !== null}
                                  onClick={() => void handleExportEventAttendeesCsv(event.id)}
                                  title={
                                    event.registered_count === 0
                                      ? 'No attendees registered yet'
                                      : `Export participant list for ${event.title} as CSV`
                                  }
                                  aria-label={`Export Attendee List for ${event.title}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap"
                                >
                                  {isExporting ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                                  ) : (
                                    <Download className="w-3.5 h-3.5" />
                                  )}
                                  Export Attendee List
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(event)}
                                  aria-label={`Edit ${event.title}`}
                                  className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteEventId(event.id)}
                                  aria-label={`Delete ${event.title}`}
                                  className="p-1.5 text-red-600 hover:text-red-800 hover:bg-red-50 rounded-md transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 3: REGISTERED USERS / NEW SIGN-UPS                            */}
      {/* ================================================================= */}
      {activeTab === 'users' && (
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search users by name, email, or department..."
                aria-label="Search registered users"
                className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <button
              type="button"
              disabled={filteredUsers.length === 0}
              onClick={handleExportUsersCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              Export Users CSV
            </button>
          </div>

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              Loading registered users...
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
              <p className="font-display text-lg font-semibold text-slate-900">No users found</p>
              <p className="mt-1 text-sm text-slate-600">Try clearing your search query.</p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-5">User</th>
                      <th className="py-3 px-5">Role &amp; Source</th>
                      <th className="py-3 px-5">Department &amp; Year</th>
                      <th className="py-3 px-5 text-right">Events Registered</th>
                      <th className="py-3 px-5 text-right">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredUsers.map((u) => {
                      const isNewUser = isWithinLast24Hours(u.created_at);
                      return (
                        <tr key={u.id} className="hover:bg-slate-50/60">
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-900">{u.name}</span>
                              {isNewUser && (
                                <span className="text-[11px] font-semibold text-blue-700">New</span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">{u.email}</div>
                          </td>
                          <td className="py-3.5 px-5 text-xs">
                            <span
                              className={`font-semibold capitalize ${
                                u.role === 'admin' ? 'text-blue-700' : 'text-slate-700'
                              }`}
                            >
                              {u.role}
                            </span>
                            <span className="text-slate-400"> · </span>
                            <span className="text-slate-500">
                              {u.firebase_uid ? 'Firebase' : 'Campus Account'}
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-xs text-slate-600">
                            <div>{u.department || '—'}</div>
                            <div className="text-slate-400 mt-0.5">{u.year || '—'}</div>
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono text-xs tabular-nums font-medium text-slate-800">
                            {u.registration_count}
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                            {formatTimestamp(u.created_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Modals */}
      <EventFormModal
        isOpen={formModalOpen}
        editingEvent={editingEvent}
        onClose={() => setFormModalOpen(false)}
        onSubmit={handleSaveEvent}
      />

      <AttendeesModal
        eventId={attendeesEventId}
        onClose={() => setAttendeesEventId(null)}
      />
    </div>
  );
}
