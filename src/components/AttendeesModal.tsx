import { useEffect, useState } from 'react';
import { X, Download, Loader2 } from 'lucide-react';
import type { AttendeeRecord } from '../types/index.ts';
import { apiGetEventAttendees } from '../services/api.ts';
import { formatEventDate, formatTimestamp } from '../utils/format.ts';

interface AttendeesModalProps {
  eventId: number | null;
  onClose: () => void;
}

export function AttendeesModal({ eventId, onClose }: AttendeesModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [eventMeta, setEventMeta] = useState<{
    id: number;
    title: string;
    date: string;
    venue: string;
    capacity: number;
  } | null>(null);
  const [attendees, setAttendees] = useState<AttendeeRecord[]>([]);

  useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    setLoading(true);
    setError('');

    apiGetEventAttendees(eventId)
      .then((res) => {
        if (!cancelled) {
          setEventMeta(res.event);
          setAttendees(res.attendees);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load attendees.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [eventId]);

  if (!eventId) return null;

  const handleExportCsv = () => {
    if (!eventMeta || attendees.length === 0) return;
    const headers = [
      'Registration ID',
      'Student Name',
      'Email',
      'Department',
      'Academic Year',
      'Event Title',
      'Event Date',
      'Venue',
      'Registered At',
    ];
    const rows = attendees.map((a) => [
      a.registration_id,
      a.name,
      a.email,
      a.department || 'Not specified',
      a.year || 'Not specified',
      eventMeta.title,
      eventMeta.date,
      eventMeta.venue,
      formatTimestamp(a.registered_at),
    ]);
    const csv = [headers, ...rows]
      .map((line) =>
        line
          .map((cell) => {
            const str = String(cell);
            const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
            return `"${safe.replace(/"/g, '""')}"`;
          })
          .join(',')
      )
      .join('\n');

    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const slug =
      eventMeta.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'event';
    link.download = `${slug}-attendees.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="attendees-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h2 id="attendees-modal-title" className="font-display text-lg font-bold text-slate-900">
              {eventMeta ? eventMeta.title : 'Registered Students'}
            </h2>
            {eventMeta && (
              <p className="mt-0.5 text-xs text-slate-500">
                <span className="font-mono tabular-nums">{formatEventDate(eventMeta.date)}</span>
                {' · '}
                {eventMeta.venue}
                {' · '}
                <span className="font-mono tabular-nums font-medium text-slate-700">
                  {attendees.length} / {eventMeta.capacity} registered
                </span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {attendees.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export Attendee List
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close attendee list"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              Loading registered students...
            </div>
          ) : error ? (
            <div className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          ) : attendees.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-medium text-slate-900">No students registered yet</p>
              <p className="mt-1 text-sm text-slate-500">
                Students who register for this event will appear in this roster automatically.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Student</th>
                    <th className="py-2.5 px-4">Email</th>
                    <th className="py-2.5 px-4">Department</th>
                    <th className="py-2.5 px-4">Year</th>
                    <th className="py-2.5 px-4 text-right">Registered</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {attendees.map((student) => (
                    <tr key={student.registration_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {student.name}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{student.email}</td>
                      <td className="py-3 px-4 text-slate-600">
                        {student.department || '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {student.year || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                        {formatTimestamp(student.registered_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
