import { useEffect, useRef, useState } from 'react';
import { CalendarDays, CheckCircle2, Ticket, Users } from 'lucide-react';

interface HomeStatsStripProps {
  scheduledEvents: number;
  openSeats: number;
  bookedSeats: number;
  activeClubs: number;
  loading: boolean;
}

const ANIMATION_DURATION_MS = 800;

function useCountUp(target: number, enabled: boolean): number {
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setDisplayValue(0);
      return;
    }

    if (target <= 0) {
      setDisplayValue(0);
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setDisplayValue(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / ANIMATION_DURATION_MS);
      // Smooth cubic ease-out curve
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(eased * target));

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setDisplayValue(target);
      }
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [target, enabled]);

  return displayValue;
}

export function HomeStatsStrip({
  scheduledEvents,
  openSeats,
  bookedSeats,
  activeClubs,
  loading,
}: HomeStatsStripProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const node = sectionRef.current;
    if (!node) return;

    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const shouldAnimate = inView && !loading;

  const animatedEvents = useCountUp(scheduledEvents, shouldAnimate);
  const animatedOpenSeats = useCountUp(openSeats, shouldAnimate);
  const animatedBookedSeats = useCountUp(bookedSeats, shouldAnimate);
  const animatedClubs = useCountUp(activeClubs, shouldAnimate);

  // Dynamically calculate total capacity and percentage from live data
  const totalSeats = bookedSeats + openSeats;
  const filledPercent = totalSeats > 0 ? Math.round((bookedSeats / totalSeats) * 100) : 0;
  const exactProgressWidth =
    totalSeats > 0 ? Math.min(100, (bookedSeats / totalSeats) * 100) : 0;

  return (
    <section
      ref={sectionRef}
      aria-label="Campus event snapshot statistics"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-6"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-6 sm:gap-0 sm:divide-x sm:divide-slate-200">
          {/* 1. Scheduled campus events */}
          <div
            aria-label={
              loading
                ? 'Scheduled campus events: loading'
                : `Scheduled campus events: ${scheduledEvents}`
            }
            className="min-w-0 flex flex-col sm:pr-5 lg:pr-6"
          >
            <div
              className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <CalendarDays className="w-5 h-5" />
            </div>
            <div className="mt-4 h-10 md:h-12 flex items-end">
              <p className="font-display text-4xl md:text-5xl font-bold tabular-nums leading-none text-slate-900">
                {loading ? '—' : animatedEvents.toLocaleString()}
              </p>
            </div>
            <p className="mt-2.5 h-10 text-sm font-medium text-slate-600 leading-snug">
              Scheduled campus events
            </p>
          </div>

          {/* 2. Seats still open */}
          <div
            aria-label={
              loading ? 'Seats still open: loading' : `Seats still open: ${openSeats}`
            }
            className="min-w-0 flex flex-col sm:px-5 lg:px-6"
          >
            <div
              className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <Ticket className="w-5 h-5" />
            </div>
            <div className="mt-4 h-10 md:h-12 flex items-end">
              <p className="font-display text-4xl md:text-5xl font-bold tabular-nums leading-none text-slate-900">
                {loading ? '—' : animatedOpenSeats.toLocaleString()}
              </p>
            </div>
            <p className="mt-2.5 h-10 text-sm font-medium text-slate-600 leading-snug">
              Seats still open
            </p>
          </div>

          {/* 3. Seats booked + dynamic fill progress bar */}
          <div
            aria-label={
              loading
                ? 'Seats booked: loading'
                : `Seats booked: ${bookedSeats} of ${totalSeats} seats filled (${filledPercent}%)`
            }
            className="min-w-0 flex flex-col sm:px-5 lg:px-6"
          >
            <div
              className="w-10 h-10 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="mt-4 h-10 md:h-12 flex items-end">
              <p className="font-display text-4xl md:text-5xl font-bold tabular-nums leading-none text-slate-900">
                {loading ? '—' : animatedBookedSeats.toLocaleString()}
              </p>
            </div>
            <p className="mt-2.5 h-10 text-sm font-medium text-slate-600 leading-snug">
              Seats booked
            </p>
            <div className="mt-1 space-y-1.5">
              <div
                role="progressbar"
                aria-valuenow={loading ? 0 : filledPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Percentage of campus event seats filled"
                className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden"
              >
                <div
                  className="h-full rounded-full bg-purple-600 transition-[width] duration-700 ease-out"
                  style={{ width: loading || !inView ? '0%' : `${exactProgressWidth}%` }}
                />
              </div>
              <p className="text-xs font-medium text-slate-600 tabular-nums leading-snug">
                {loading
                  ? 'Calculating seat capacity...'
                  : `${bookedSeats.toLocaleString()} of ${totalSeats.toLocaleString()} seats filled (${filledPercent}%)`}
              </p>
            </div>
          </div>

          {/* 4. Active clubs & departments */}
          <div
            aria-label={
              loading
                ? 'Active clubs and departments: loading'
                : `Active clubs and departments: ${activeClubs}`
            }
            className="min-w-0 flex flex-col sm:pl-5 lg:pl-6"
          >
            <div
              className="w-10 h-10 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <Users className="w-5 h-5" />
            </div>
            <div className="mt-4 h-10 md:h-12 flex items-end">
              <p className="font-display text-4xl md:text-5xl font-bold tabular-nums leading-none text-slate-900">
                {loading ? '—' : animatedClubs.toLocaleString()}
              </p>
            </div>
            <p className="mt-2.5 h-10 text-sm font-medium text-slate-600 leading-snug">
              Active clubs &amp; departments
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
