import { ArrowUpRight, Star } from 'lucide-react';
import type { EventItem } from '../types/index.ts';
import { formatEventDate } from '../utils/format.ts';
import { CATEGORY_THEME } from '../config/categoryTheme.ts';
import { useFavorites } from '../context/FavoritesContext.tsx';
import { EventImage } from './EventImage.tsx';

interface EventCardProps {
  event: EventItem;
  onSelect: (eventId: number) => void;
}

/**
 * Clean editorial event card with local-state star/favorite toggle.
 */
export function EventCard({ event, onSelect }: EventCardProps) {
  const { isFavorite, toggleFavorite } = useFavorites();
  const starred = isFavorite(event.id);
  const isFull = event.seats_left === 0;
  const isLowSeats = !isFull && event.seats_left <= 5;
  const categoryTheme = CATEGORY_THEME[event.category];
  const CategoryIcon = categoryTheme.icon;

  return (
    <article className="relative group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col transition-colors duration-150 hover:border-blue-300">
      {/* Star / Favorite Toggle Button (sibling to card button to avoid nested interactive elements) */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          toggleFavorite(event.id);
        }}
        aria-pressed={starred}
        aria-label={
          starred
            ? `Remove ${event.title} from My Interests`
            : `Star ${event.title} to add to My Interests`
        }
        title={starred ? 'Saved in My Interests' : 'Save to My Interests'}
        className={`absolute top-3 right-3 z-10 w-9 h-9 rounded-full inline-flex items-center justify-center border shadow-sm backdrop-blur-xs transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
          starred
            ? 'bg-white border-amber-300 text-amber-500 scale-100'
            : 'bg-white/90 border-slate-200/90 text-slate-500 hover:text-amber-500 hover:bg-white hover:border-amber-200'
        }`}
      >
        <Star
          className={`w-4 h-4 transition-transform duration-150 ${
            starred ? 'fill-amber-400 text-amber-500 scale-110' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      <button
        type="button"
        onClick={() => onSelect(event.id)}
        className="text-left flex flex-col flex-1 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-600"
      >
        <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
          <EventImage
            src={event.image_url}
            alt={`${event.title} at ${event.venue}`}
            title={event.title}
            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        </div>

        <div className="p-5 flex flex-col flex-1">
          {/* Category badge + date/time */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold"
              style={{ backgroundColor: categoryTheme.tint, color: categoryTheme.color }}
            >
              <CategoryIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
              {categoryTheme.label}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatEventDate(event.date)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{event.time}</span>
          </div>

          <h3 className="mt-2 font-display text-lg font-semibold text-slate-900 leading-snug group-hover:text-blue-700 transition-colors">
            {event.title}
          </h3>

          <p className="mt-2 text-sm text-slate-600 line-clamp-2 leading-relaxed">
            {event.description}
          </p>

          <div className="mt-auto pt-4">
            <div className="text-xs text-slate-500 truncate">
              {event.venue} · {event.organizer}
            </div>

            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <div className="text-xs font-mono tabular-nums">
                {event.is_registered ? (
                  <span className="font-sans font-semibold text-emerald-700">Registered</span>
                ) : isFull ? (
                  <span className="font-sans font-semibold text-red-700">Seats full</span>
                ) : isLowSeats ? (
                  <span className="font-semibold text-amber-700">
                    {event.seats_left} {event.seats_left === 1 ? 'seat' : 'seats'} left
                  </span>
                ) : (
                  <span className="text-slate-600">
                    {event.seats_left} / {event.capacity} seats left
                  </span>
                )}
              </div>

              <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 group-hover:translate-x-0.5 transition-transform whitespace-nowrap shrink-0">
                View details
                <ArrowUpRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>
        </div>
      </button>
    </article>
  );
}
