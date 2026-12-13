import { useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Check, Copy, Download, X } from 'lucide-react';
import type { StudentTicket } from '../types/index.ts';
import { formatEventDate, formatTimestamp } from '../utils/format.ts';
import { downloadTicketPng } from '../utils/ticketDownload.ts';

interface TicketQrModalProps {
  ticket: StudentTicket | null;
  onClose: () => void;
}

export function TicketQrModal({ ticket, onClose }: TicketQrModalProps) {
  const qrWrapperRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!ticket) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [ticket, onClose]);

  if (!ticket) return null;

  const statusConfig =
    ticket.status === 'checked_in'
      ? { label: 'Checked In', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200' }
      : ticket.status === 'cancelled'
        ? { label: 'Cancelled', colorClass: 'text-red-700 bg-red-50 border-red-200' }
        : { label: 'Valid Ticket', colorClass: 'text-blue-700 bg-blue-50 border-blue-200' };

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(ticket.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  };

  const handleDownload = () => {
    const canvas = qrWrapperRef.current?.querySelector('canvas') ?? null;
    downloadTicketPng(ticket, canvas);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`QR Ticket for ${ticket.eventTitle}`}
      className="fixed inset-0 z-50 bg-white flex flex-col overflow-y-auto"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 px-5 sm:px-8 py-4 border-b border-slate-200 bg-white sticky top-0">
        <div>
          <p className="text-xs font-semibold text-blue-700">CampusPulse Event Pass</p>
          <p className="text-xs text-slate-500">Hold screen steady for organizer QR scanner</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
        >
          <X className="w-4 h-4" />
          Close
        </button>
      </div>

      {/* High-Brightness White QR Stage */}
      <div className="flex-1 flex flex-col items-center justify-center px-5 py-8 sm:py-12 bg-white">
        <div className="w-full max-w-md text-center space-y-6">
          <div className="space-y-1.5">
            <span
              className={`inline-block px-3 py-1 text-xs font-semibold border rounded-md ${statusConfig.colorClass}`}
            >
              {statusConfig.label}
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {ticket.eventTitle}
            </h2>
            <p className="text-sm text-slate-600">
              <span className="font-mono text-xs tabular-nums">{formatEventDate(ticket.eventDate)}</span> ·{' '}
              {ticket.eventTime} · {ticket.eventVenue}
            </p>
          </div>

          {/* Pure white high-contrast QR container */}
          <div
            ref={qrWrapperRef}
            className="inline-flex flex-col items-center justify-center p-5 bg-white border-2 border-slate-900 rounded-2xl"
          >
            <QRCodeCanvas
              value={ticket.id}
              size={256}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#000000"
              includeMargin
            />
          </div>

          <div className="space-y-2 border-t border-slate-200 pt-5">
            <p className="text-sm font-semibold text-slate-900">{ticket.studentName}</p>
            <div className="flex items-center justify-center gap-2">
              <code className="font-mono text-xs tabular-nums text-slate-700 bg-slate-100 px-2.5 py-1.5 rounded-md break-all">
                {ticket.id}
              </code>
              <button
                type="button"
                onClick={handleCopyId}
                aria-label="Copy ticket ID"
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors shrink-0"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            {ticket.status === 'checked_in' && ticket.checkedInAt && (
              <p className="text-xs text-emerald-700 font-mono tabular-nums">
                Checked in on {formatTimestamp(ticket.checkedInAt)}
              </p>
            )}
            <p className="text-xs text-slate-500">
              QR encodes only your unique ticket ID — no personal data is embedded.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
            >
              <Download className="w-4 h-4" />
              Download Ticket (PNG)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-5 py-3 min-h-[44px] text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Back to Dashboard
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
