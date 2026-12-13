import { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Maximize2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { StudentTicket } from '../types/index.ts';
import { formatCountdownLabel, formatEventDate, formatTimestamp } from '../utils/format.ts';
import { CATEGORY_THEME } from '../config/categoryTheme.ts';
import { downloadTicketPng } from '../utils/ticketDownload.ts';

interface StudentTicketCardProps {
  ticket: StudentTicket;
  isConfirmingCancel: boolean;
  isCancelling: boolean;
  onShowQr: (ticket: StudentTicket) => void;
  onViewEvent: (eventId: number) => void;
  onRequestCancel: (eventId: number) => void;
  onConfirmCancel: (eventId: number) => void;
  onKeepRegistration: () => void;
}

export function StudentTicketCard({
  ticket,
  isConfirmingCancel,
  isCancelling,
  onShowQr,
  onViewEvent,
  onRequestCancel,
  onConfirmCancel,
  onKeepRegistration,
}: StudentTicketCardProps) {
  const qrContainerRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);

  const isValid = ticket.status === 'valid';
  const isCheckedIn = ticket.status === 'checked_in';
  const isCancelled = ticket.status === 'cancelled';

  const handleCopyTicketId = async () => {
    try {
      await navigator.clipboard.writeText(ticket.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard API failure
    }
  };

  const handleDownloadPng = () => {
    const canvas = qrContainerRef.current?.querySelector('canvas') ?? null;
    downloadTicketPng(ticket, canvas);
  };

  return (
    <article
      className={`bg-white border rounded-xl overflow-hidden flex flex-col justify-between transition-colors ${
        isCancelled ? 'border-slate-200 opacity-85' : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      {/* Ticket Upper Body */}
      <div className="p-5 flex flex-col sm:flex-row gap-5">
        {/* Left Details */}
        <div className="flex-1 min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
              {(() => {
                const catTheme = CATEGORY_THEME[ticket.eventCategory];
                const CatIcon = catTheme.icon;
                return (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold"
                    style={{ backgroundColor: catTheme.tint, color: catTheme.color }}
                  >
                    <CatIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                    {catTheme.label}
                  </span>
                );
              })()}
              <span aria-hidden="true">·</span>
              <span>{ticket.eventOrganizer}</span>
            </div>

            {/* Semantic Status Badge with Icon + Explicit Text */}
            {isCheckedIn ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md whitespace-nowrap">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Checked In
              </span>
            ) : isCancelled ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-md whitespace-nowrap">
                <XCircle className="w-3.5 h-3.5" />
                Cancelled
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-md whitespace-nowrap">
                <ShieldCheck className="w-3.5 h-3.5" />
                Valid
              </span>
            )}
          </div>

          <div>
            <button
              type="button"
              onClick={() => onViewEvent(ticket.eventId)}
              className="font-display text-lg font-bold tracking-tight text-slate-900 hover:text-blue-700 text-left leading-snug"
            >
              {ticket.eventTitle}
            </button>
            <p className="mt-1 text-sm text-slate-600">
              <span className="font-mono text-xs tabular-nums text-slate-800">
                {formatEventDate(ticket.eventDate)}
              </span>{' '}
              · {ticket.eventTime}
              {isValid && (
                <span className="text-blue-700 font-medium">
                  {' '}
                  · {formatCountdownLabel(ticket.eventDate)}
                </span>
              )}
            </p>
            <p className="mt-0.5 text-sm text-slate-600">{ticket.eventVenue}</p>
          </div>

          <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div>
              <p className="text-slate-500">Attendee</p>
              <p className="font-semibold text-slate-900 mt-0.5 truncate">{ticket.studentName}</p>
            </div>
            <div>
              <p className="text-slate-500">Ticket ID</p>
              <div className="mt-0.5 flex items-center gap-1.5">
                <code
                  title={ticket.id}
                  className="font-mono text-[11px] tabular-nums text-slate-800 truncate max-w-[165px]"
                >
                  {ticket.id}
                </code>
                <button
                  type="button"
                  onClick={handleCopyTicketId}
                  aria-label="Copy ticket ID"
                  className="p-1 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100 transition-colors shrink-0"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {isCheckedIn && ticket.checkedInAt && (
            <p className="text-xs text-emerald-700 font-mono tabular-nums">
              Checked in on {formatTimestamp(ticket.checkedInAt)}
              {ticket.checkedInByName ? ` by ${ticket.checkedInByName}` : ''}
            </p>
          )}
        </div>

        {/* Right QR Code Stub */}
        <div className="sm:pl-5 sm:border-l sm:border-dashed sm:border-slate-200 flex flex-row sm:flex-col items-center justify-between sm:justify-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onShowQr(ticket)}
            aria-label={`Open full-screen QR code for ${ticket.eventTitle}`}
            className="p-2 bg-white border border-slate-200 rounded-lg hover:border-blue-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <div ref={qrContainerRef} className={isCancelled ? 'opacity-40 grayscale' : ''}>
              <QRCodeCanvas
                value={ticket.id}
                size={112}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#000000"
                includeMargin
              />
            </div>
          </button>
          <p className="text-[11px] text-slate-500 text-right sm:text-center max-w-[130px]">
            {isCancelled ? 'Ticket inactive' : 'Tap QR for bright full-screen pass'}
          </p>
        </div>
      </div>

      {/* Action Footer */}
      <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onShowQr(ticket)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Show QR
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Ticket
          </button>
        </div>

        {/* Cancel / Unregister controls (only available for valid, non-checked-in tickets) */}
        {isValid && (
          <div className="flex items-center gap-2">
            {isConfirmingCancel ? (
              <>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => onConfirmCancel(ticket.eventId)}
                  className="px-3 py-2 min-h-[36px] text-xs font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 disabled:opacity-60 whitespace-nowrap"
                >
                  {isCancelling ? 'Cancelling...' : 'Confirm Cancel'}
                </button>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={onKeepRegistration}
                  className="px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Keep
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onRequestCancel(ticket.eventId)}
                className="text-xs font-semibold text-red-700 hover:text-red-900 px-2 py-1.5 whitespace-nowrap"
              >
                Unregister
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
