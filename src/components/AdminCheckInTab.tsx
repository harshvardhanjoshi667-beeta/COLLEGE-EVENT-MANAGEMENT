import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Download,
  Keyboard,
  Loader2,
  RefreshCw,
  Search,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CheckInResponse,
  EventAttendanceResponse,
  EventItem,
  TicketStatus,
} from '../types/index.ts';
import { apiCheckInTicket, apiGetEventAttendance } from '../services/api.ts';
import { formatEventDate, formatTimestamp } from '../utils/format.ts';
import { triggerCheckInFeedback } from '../utils/feedbackSound.ts';

interface AdminCheckInTabProps {
  events: EventItem[];
  onAttendanceChanged?: () => void;
}

const QR_READER_ELEMENT_ID = 'campuspulse-qr-reader';

function exportAttendanceCsv(attendance: EventAttendanceResponse) {
  const headers = [
    'Ticket ID',
    'Student Name',
    'Email',
    'Department',
    'Year',
    'Status',
    'Registered At',
    'Checked In At',
    'Checked In By',
  ];
  const rows = attendance.attendees.map((a) => [
    a.ticketId,
    a.studentName,
    a.studentEmail,
    a.department || 'Not specified',
    a.year || 'Not specified',
    a.status === 'checked_in' ? 'Checked In' : a.status === 'cancelled' ? 'Cancelled' : 'Valid',
    formatTimestamp(a.createdAt),
    a.checkedInAt ? formatTimestamp(a.checkedInAt) : '',
    a.checkedInByName || '',
  ]);
  const csv = [headers, ...rows]
    .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');

  const safeSlug = attendance.event.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40);

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `attendance-${safeSlug || attendance.event.id}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function AdminCheckInTab({ events, onAttendanceChanged }: AdminCheckInTabProps) {
  const [selectedEventId, setSelectedEventId] = useState<number>(() => events[0]?.id ?? 0);
  const [attendance, setAttendance] = useState<EventAttendanceResponse | null>(null);
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [attendanceError, setAttendanceError] = useState('');

  // Scanner state
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isValidatingRef = useRef(false);
  const lastScanRef = useRef<{ ticketId: string; timestamp: number }>({
    ticketId: '',
    timestamp: 0,
  });
  const [cameraActive, setCameraActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Manual ticket entry & validation result
  const [manualTicketId, setManualTicketId] = useState('');
  const [submittingTicketId, setSubmittingTicketId] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<CheckInResponse | null>(null);

  // Attendee list search & status filter
  const [attendeeSearch, setAttendeeSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');

  // Ensure a valid default event is chosen once events finish loading
  useEffect(() => {
    if (events.length > 0 && !events.some((e) => e.id === selectedEventId)) {
      setSelectedEventId(events[0].id);
    }
  }, [events, selectedEventId]);

  const fetchAttendance = useCallback(
    async (eventId: number, silent = false) => {
      if (!eventId) return;
      if (!silent) setLoadingAttendance(true);
      try {
        const res = await apiGetEventAttendance(eventId);
        setAttendance(res);
        setAttendanceError('');
      } catch (err) {
        setAttendanceError(
          err instanceof Error ? err.message : 'Unable to load live event attendance.'
        );
      } finally {
        if (!silent) setLoadingAttendance(false);
      }
    },
    []
  );

  // Load attendance whenever the selected event changes & poll gently every 12s for live updates
  useEffect(() => {
    if (!selectedEventId) return;
    setScanResult(null);
    void fetchAttendance(selectedEventId, false);
    const interval = window.setInterval(() => {
      void fetchAttendance(selectedEventId, true);
    }, 12000);
    return () => window.clearInterval(interval);
  }, [selectedEventId, fetchAttendance]);

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    setCameraActive(false);
    setStartingCamera(false);
    if (!instance) return;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
    } catch {
      // Ignore stop errors if stream already ended
    }
    try {
      instance.clear();
    } catch {
      // Ignore DOM clear errors
    }
  }, []);

  // Always stop camera cleanly when switching away from the Check-In tab
  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const validateAndCheckIn = useCallback(
    async (rawTicketId: string) => {
      const cleanedId = rawTicketId.trim();
      if (!cleanedId || !selectedEventId) return;
      if (isValidatingRef.current) return;

      isValidatingRef.current = true;
      setSubmittingTicketId(cleanedId);

      try {
        const res = await apiCheckInTicket({
          eventId: selectedEventId,
          ticketId: cleanedId,
        });
        setScanResult(res);

        if (res.outcome === 'checked_in') {
          triggerCheckInFeedback('success', soundEnabled);
          void fetchAttendance(selectedEventId, true);
          onAttendanceChanged?.();
        } else if (res.outcome === 'already_checked_in') {
          triggerCheckInFeedback('warning', soundEnabled);
        } else {
          triggerCheckInFeedback('error', soundEnabled);
        }
      } catch (err) {
        triggerCheckInFeedback('error', soundEnabled);
        setScanResult({
          outcome: 'invalid',
          message: 'Validation error',
          detail: err instanceof Error ? err.message : 'Unable to validate ticket.',
          ticketId: cleanedId,
        });
      } finally {
        isValidatingRef.current = false;
        setSubmittingTicketId(null);
      }
    },
    [selectedEventId, soundEnabled, fetchAttendance, onAttendanceChanged]
  );

  // Keep latest callback ref so the running Html5Qrcode listener always targets the active event
  const validateRef = useRef(validateAndCheckIn);
  useEffect(() => {
    validateRef.current = validateAndCheckIn;
  }, [validateAndCheckIn]);

  const startCamera = async () => {
    if (cameraActive || startingCamera) return;
    setCameraError('');
    setStartingCamera(true);

    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          'Camera access is unavailable in this browser context. Use the Manual Ticket ID or Student Search below.'
        );
      }

      const scanner = new Html5Qrcode(QR_READER_ELEMENT_ID, { verbose: false });
      scannerRef.current = scanner;

      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1.0,
        },
        (decodedText) => {
          const ticketId = decodedText.trim();
          const now = Date.now();
          // Brief 2.5s cooldown for the exact same QR held in view
          if (
            lastScanRef.current.ticketId === ticketId &&
            now - lastScanRef.current.timestamp < 2500
          ) {
            return;
          }
          lastScanRef.current = { ticketId, timestamp: now };
          void validateRef.current(ticketId);
        },
        () => {
          // Per-frame non-match errors are expected while aiming the camera
        }
      );

      setCameraActive(true);
    } catch (err) {
      await stopCamera();
      const rawMessage = err instanceof Error ? err.message : String(err);
      if (
        rawMessage.toLowerCase().includes('permission') ||
        rawMessage.toLowerCase().includes('notallowed') ||
        rawMessage.toLowerCase().includes('denied')
      ) {
        setCameraError(
          'Camera permission was denied. Allow camera access in your browser site settings and tap Start Camera again, or use the manual Ticket ID / Attendee Search right below.'
        );
      } else if (
        rawMessage.toLowerCase().includes('notfound') ||
        rawMessage.toLowerCase().includes('no camera') ||
        rawMessage.toLowerCase().includes('requested device not found')
      ) {
        setCameraError(
          'No camera was detected on this device. You can still validate tickets instantly using Manual Ticket ID entry or Attendee Search below.'
        );
      } else {
        setCameraError(
          rawMessage ||
            'Unable to start camera scanner. Use the Manual Ticket ID or Attendee Search fallback below.'
        );
      }
    } finally {
      setStartingCamera(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTicketId.trim()) return;
    await validateAndCheckIn(manualTicketId);
    setManualTicketId('');
  };

  const filteredAttendees = useMemo(() => {
    const list = attendance?.attendees ?? [];
    const q = attendeeSearch.trim().toLowerCase();
    return list.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (q) {
        const hay = [a.studentName, a.studentEmail, a.department, a.year, a.ticketId]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [attendance, attendeeSearch, statusFilter]);

  if (events.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <p className="font-display text-lg font-semibold text-slate-900">
          No events available for check-in
        </p>
        <p className="mt-1 text-sm text-slate-600">
          Create a campus event first so students can register and receive QR tickets.
        </p>
      </div>
    );
  }

  const summary = attendance?.summary;

  return (
    <section className="space-y-5" aria-label="Organizer QR Check-In Console">
      {/* 1. Event Picker & Live Attendance Progress Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex-1 min-w-0">
            <label
              htmlFor="checkin-event-select"
              className="block text-xs font-semibold text-slate-600 mb-1.5"
            >
              Active Event for Check-In
            </label>
            <select
              id="checkin-event-select"
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(Number(e.target.value))}
              className="w-full lg:max-w-lg px-3.5 py-2.5 min-h-[44px] text-sm font-semibold text-slate-900 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} ({formatEventDate(ev.date)} · {ev.registered_count} registered)
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              {soundEnabled ? (
                <>
                  <Volume2 className="w-4 h-4 text-blue-700" />
                  Sound On
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4 text-slate-400" />
                  Muted
                </>
              )}
            </button>

            <button
              type="button"
              disabled={loadingAttendance}
              onClick={() => void fetchAttendance(selectedEventId, false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-4 h-4 ${loadingAttendance ? 'animate-spin text-blue-700' : ''}`} />
              Sync
            </button>

            <button
              type="button"
              disabled={!attendance || attendance.attendees.length === 0}
              onClick={() => attendance && exportAttendanceCsv(attendance)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Export Attendance CSV
            </button>
          </div>
        </div>

        {/* Live Attendance Counter & Progress Bar */}
        <div className="pt-4 border-t border-slate-100">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-slate-500">Live Attendance</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900">
                Checked in{' '}
                <span className="font-mono tabular-nums text-emerald-700">
                  {loadingAttendance && !summary ? '—' : summary?.checkedInCount ?? 0}
                </span>{' '}
                <span className="text-slate-400 font-normal">/</span> Registered{' '}
                <span className="font-mono tabular-nums text-slate-900">
                  {loadingAttendance && !summary ? '—' : summary?.registeredCount ?? 0}
                </span>
              </p>
            </div>

            <div className="text-right font-mono text-xs tabular-nums text-slate-600">
              <span className="text-base font-bold text-blue-700">
                {summary ? `${summary.checkInRate}%` : '0%'}
              </span>
              <span className="ml-2 text-slate-500">
                {summary
                  ? `${Math.max(0, summary.registeredCount - summary.checkedInCount)} remaining`
                  : ''}
              </span>
            </div>
          </div>

          <div
            role="progressbar"
            aria-valuenow={summary?.checkInRate ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Event check-in progress"
            className="mt-3 h-3 w-full bg-slate-100 rounded-full overflow-hidden"
          >
            <div
              className="h-full bg-emerald-600 rounded-full transition-all duration-300"
              style={{ width: `${summary?.checkInRate ?? 0}%` }}
            />
          </div>
        </div>
      </div>

      {attendanceError && (
        <div className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {attendanceError}
        </div>
      )}

      {/* 2. Full-Width Scan Result Banner (Green / Yellow / Red) */}
      {scanResult && (
        <div
          role="status"
          aria-live="assertive"
          className={`rounded-xl p-5 flex items-start justify-between gap-4 border ${
            scanResult.outcome === 'checked_in'
              ? 'bg-emerald-600 border-emerald-700 text-white'
              : scanResult.outcome === 'already_checked_in'
                ? 'bg-amber-400 border-amber-500 text-slate-950'
                : 'bg-red-600 border-red-700 text-white'
          }`}
        >
          <div className="flex items-start gap-3.5 min-w-0">
            {scanResult.outcome === 'checked_in' ? (
              <CheckCircle2 className="w-7 h-7 shrink-0 mt-0.5" />
            ) : scanResult.outcome === 'already_checked_in' ? (
              <AlertTriangle className="w-7 h-7 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-7 h-7 shrink-0 mt-0.5" />
            )}

            <div className="min-w-0">
              <p className="font-display text-xl font-bold leading-tight">
                {scanResult.outcome === 'checked_in'
                  ? `Checked in — ${scanResult.studentName}`
                  : scanResult.outcome === 'already_checked_in'
                    ? `Already checked in${
                        scanResult.checkedInAt
                          ? ` at ${formatTimestamp(scanResult.checkedInAt)}`
                          : ''
                      }`
                    : scanResult.message}
              </p>
              <p
                className={`mt-1 text-sm ${
                  scanResult.outcome === 'already_checked_in' ? 'text-slate-900' : 'text-white/95'
                }`}
              >
                {scanResult.outcome === 'already_checked_in'
                  ? `${scanResult.studentName || 'Student'}${
                      scanResult.checkedInByName ? ` · Verified by ${scanResult.checkedInByName}` : ''
                    }`
                  : scanResult.detail}
              </p>
              <p
                className={`mt-1.5 font-mono text-xs tabular-nums break-all ${
                  scanResult.outcome === 'already_checked_in' ? 'text-slate-800' : 'text-white/80'
                }`}
              >
                Ticket ID: {scanResult.ticketId}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setScanResult(null)}
            aria-label="Dismiss scan result"
            className={`p-2 rounded-lg shrink-0 transition-colors ${
              scanResult.outcome === 'already_checked_in'
                ? 'hover:bg-amber-500/40 text-slate-950'
                : 'hover:bg-white/15 text-white'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* 3. Scanner + Manual Fallback Grid (Mobile-First Stacked -> 2-Col Desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Camera QR Scanner */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Camera QR Scanner
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Point your rear camera at a student&apos;s CampusPulse QR pass
              </p>
            </div>

            {cameraActive ? (
              <button
                type="button"
                onClick={() => void stopCamera()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap shrink-0"
              >
                <CameraOff className="w-4 h-4" />
                Stop Camera
              </button>
            ) : (
              <button
                type="button"
                disabled={startingCamera}
                onClick={() => void startCamera()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {startingCamera ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
                {startingCamera ? 'Starting...' : 'Start Camera'}
              </button>
            )}
          </div>

          {cameraError && (
            <div className="px-4 py-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-950 leading-relaxed">
              <p className="font-semibold mb-0.5">Camera Unavailable</p>
              <p>{cameraError}</p>
            </div>
          )}

          {/* Dedicated html5-qrcode mount container */}
          <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-200 min-h-[250px] flex items-center justify-center">
            <div id={QR_READER_ELEMENT_ID} className="w-full" />
            {!cameraActive && !startingCamera && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-50">
                <Camera className="w-8 h-8 text-slate-400 mb-2.5" />
                <p className="text-sm font-semibold text-slate-800">Camera scanner is paused</p>
                <p className="mt-1 text-xs text-slate-500 max-w-xs">
                  Tap &ldquo;Start Camera&rdquo; to scan student QR codes, or use the manual ticket
                  check-in form alongside.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Manual Fallback + Recent Check-Ins */}
        <div className="lg:col-span-6 space-y-5 flex flex-col">
          {/* Manual Ticket ID Entry */}
          <form
            onSubmit={handleManualSubmit}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-blue-700" />
              <h2 className="font-display text-base font-bold text-slate-900">
                Manual Ticket ID Entry
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Type or paste a student&apos;s UUID ticket ID when camera scanning isn&apos;t
              available.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={manualTicketId}
                onChange={(e) => setManualTicketId(e.target.value)}
                placeholder="e.g. 550e8400-e29b-41d4-a716-446655440000"
                aria-label="Enter Ticket ID"
                className="flex-1 px-3.5 py-2.5 min-h-[44px] font-mono text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={!manualTicketId.trim() || submittingTicketId !== null}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {submittingTicketId ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                Check In Ticket
              </button>
            </div>
          </form>

          {/* Recent Check-Ins Feed */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex-1">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Recent Check-Ins
                </h2>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {attendance?.recentCheckIns.length ?? 0} latest
              </span>
            </div>

            {loadingAttendance && !attendance ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                Loading recent check-ins...
              </div>
            ) : !attendance || attendance.recentCheckIns.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                No students have checked in to this event yet. Scanned attendees will appear here
                live.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-[210px] overflow-y-auto">
                {attendance.recentCheckIns.map((item) => (
                  <li
                    key={item.ticketId}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{item.studentName}</p>
                      <p className="text-slate-500 truncate">
                        {item.checkedInByName ? `Scanned by ${item.checkedInByName}` : item.studentEmail}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-emerald-700 whitespace-nowrap shrink-0">
                      {item.checkedInAt ? formatTimestamp(item.checkedInAt) : 'Just now'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* 4. Searchable Attendee List with Status & One-Tap Fallback Check-In */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={attendeeSearch}
              onChange={(e) => setAttendeeSearch(e.target.value)}
              placeholder="Search attendee by name, email, or ticket ID..."
              aria-label="Search event attendees"
              className="w-full pl-10 pr-4 py-2.5 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          <div
            role="group"
            aria-label="Filter attendees by ticket status"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start md:self-auto"
          >
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'valid', label: 'Valid' },
                { key: 'checked_in', label: 'Checked In' },
                { key: 'cancelled', label: 'Cancelled' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === opt.key
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {loadingAttendance && !attendance ? (
          <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
            Loading attendee roster...
          </div>
        ) : filteredAttendees.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No attendees match your current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5">Student</th>
                  <th className="py-3 px-5">Ticket ID</th>
                  <th className="py-3 px-5">Status</th>
                  <th className="py-3 px-5">Check-In Details</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredAttendees.map((att) => {
                  const isBusy = submittingTicketId === att.ticketId;
                  return (
                    <tr key={att.ticketId} className="hover:bg-slate-50/60">
                      <td className="py-3.5 px-5">
                        <p className="font-semibold text-slate-900">{att.studentName}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {att.studentEmail}
                          {att.department ? ` · ${att.department}` : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-5 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        <span title={att.ticketId}>{att.ticketId.slice(0, 13)}…</span>
                      </td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        {att.status === 'checked_in' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Checked In
                          </span>
                        ) : att.status === 'cancelled' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-md">
                            <XCircle className="w-3.5 h-3.5" />
                            Cancelled
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-md">
                            Valid
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-xs text-slate-600 whitespace-nowrap">
                        {att.checkedInAt ? (
                          <div>
                            <p className="font-mono tabular-nums text-slate-800">
                              {formatTimestamp(att.checkedInAt)}
                            </p>
                            {att.checkedInByName && (
                              <p className="text-slate-500 mt-0.5">By {att.checkedInByName}</p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {att.status === 'valid' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void validateAndCheckIn(att.ticketId)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
                          >
                            {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            Check In
                          </button>
                        ) : att.status === 'checked_in' ? (
                          <span className="text-xs font-medium text-emerald-700">Verified</span>
                        ) : (
                          <span className="text-xs text-slate-400">Inactive</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
