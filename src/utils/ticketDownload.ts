import type { StudentTicket } from '../types/index.ts';
import { formatEventDate } from './format.ts';

/**
 * Generates and downloads a crisp, high-resolution printable PNG event pass
 * using an offscreen Canvas and the rendered QRCodeCanvas (which encodes only the ticket UUID).
 */
export function downloadTicketPng(
  ticket: StudentTicket,
  qrSourceCanvas: HTMLCanvasElement | null
): void {
  const width = 920;
  const height = 460;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Clean white pass background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle outer hairline border
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 12, width - 24, height - 24);

  // Top academic blue header bar
  ctx.fillStyle = '#1D4ED8';
  ctx.fillRect(12, 12, width - 24, 68);

  // Brand title in header
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('CampusPulse · Official Event Ticket', 40, 54);

  // Status label on top right of header
  const statusLabel =
    ticket.status === 'checked_in'
      ? 'CHECKED IN'
      : ticket.status === 'cancelled'
        ? 'CANCELLED'
        : 'VALID';
  ctx.font = '700 14px "JetBrains Mono", monospace';
  const statusWidth = ctx.measureText(statusLabel).width;
  ctx.fillStyle =
    ticket.status === 'checked_in'
      ? '#D1FAE5'
      : ticket.status === 'cancelled'
        ? '#FEE2E2'
        : '#DBEAFE';
  ctx.fillRect(width - statusWidth - 68, 28, statusWidth + 32, 34);
  ctx.fillStyle =
    ticket.status === 'checked_in'
      ? '#065F46'
      : ticket.status === 'cancelled'
        ? '#991B1B'
        : '#1E3A8A';
  ctx.fillText(statusLabel, width - statusWidth - 52, 50);

  // Dashed vertical ticket stub divider
  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(600, 96);
  ctx.lineTo(600, height - 28);
  ctx.stroke();
  ctx.restore();

  // Left section: Event & Attendee Details
  ctx.fillStyle = '#1D4ED8';
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${ticket.eventCategory} · ${ticket.eventOrganizer}`, 40, 118);

  // Event title (wrap up to 2 lines cleanly)
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
  const maxTitleWidth = 530;
  const words = ticket.eventTitle.split(' ');
  const lines: string[] = [];
  let currentLine = '';
  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(testLine).width > maxTitleWidth && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) lines.push(currentLine);
  lines.slice(0, 2).forEach((line, index) => {
    ctx.fillText(line, 40, 158 + index * 34);
  });

  const detailsTop = lines.length > 1 ? 236 : 210;

  const drawField = (label: string, value: string, x: number, y: number, mono = false) => {
    ctx.fillStyle = '#64748B';
    ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(label, x, y);
    ctx.fillStyle = '#0F172A';
    ctx.font = mono
      ? '600 14px "JetBrains Mono", monospace'
      : '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(value, x, y + 22);
  };

  drawField('DATE & TIME', `${formatEventDate(ticket.eventDate)} · ${ticket.eventTime}`, 40, detailsTop);
  drawField('VENUE', ticket.eventVenue, 40, detailsTop + 56);
  drawField('ATTENDEE', ticket.studentName, 40, detailsTop + 112);

  // Ticket ID at bottom left
  ctx.fillStyle = '#64748B';
  ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('TICKET ID', 40, height - 56);
  ctx.fillStyle = '#1E293B';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText(ticket.id, 40, height - 34);

  // Right section: High-contrast QR code
  const qrBoxSize = 236;
  const qrX = 642;
  const qrY = 114;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(qrX, qrY, qrBoxSize, qrBoxSize);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(qrX, qrY, qrBoxSize, qrBoxSize);

  if (qrSourceCanvas) {
    ctx.drawImage(qrSourceCanvas, qrX + 8, qrY + 8, qrBoxSize - 16, qrBoxSize - 16);
  }

  ctx.fillStyle = '#475569';
  ctx.font = '600 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Scan at Event Entrance', qrX + qrBoxSize / 2, qrY + qrBoxSize + 32);
  ctx.fillStyle = '#64748B';
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillText(`ID: ${ticket.id.slice(0, 8).toUpperCase()}`, qrX + qrBoxSize / 2, qrY + qrBoxSize + 54);
  ctx.textAlign = 'left';

  const link = document.createElement('a');
  link.download = `campuspulse-ticket-${ticket.id.slice(0, 8)}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
