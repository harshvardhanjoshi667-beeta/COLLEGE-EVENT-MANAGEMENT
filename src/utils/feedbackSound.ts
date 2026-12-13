/**
 * Tactile & audio feedback helper for Organizer QR Check-In scans.
 * Uses Web Audio API (zero external audio file dependencies) + navigator.vibrate when supported.
 */
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playTone(
  ctx: AudioContext,
  frequency: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType,
  gainPeak: number
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const now = ctx.currentTime + startOffsetSec;

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function triggerCheckInFeedback(
  kind: 'success' | 'warning' | 'error',
  soundEnabled: boolean
): void {
  // Haptic feedback on mobile devices
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      if (kind === 'success') navigator.vibrate(90);
      else if (kind === 'warning') navigator.vibrate([60, 50, 60]);
      else navigator.vibrate([160, 60, 160]);
    } catch {
      // Ignore vibration permission restrictions
    }
  }

  if (!soundEnabled) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (kind === 'success') {
      // Crisp ascending two-note confirmation chime
      playTone(ctx, 660, 0, 0.11, 'sine', 0.16);
      playTone(ctx, 990, 0.09, 0.16, 'sine', 0.18);
    } else if (kind === 'warning') {
      // Distinct neutral double-beep for already checked-in
      playTone(ctx, 520, 0, 0.11, 'triangle', 0.15);
      playTone(ctx, 440, 0.13, 0.14, 'triangle', 0.15);
    } else {
      // Low error buzz for invalid / wrong event / cancelled
      playTone(ctx, 210, 0, 0.14, 'sawtooth', 0.12);
      playTone(ctx, 165, 0.14, 0.2, 'sawtooth', 0.12);
    }
  } catch {
    // Ignore audio context autoplay errors
  }
}
