import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { EVENT_CATEGORIES, type EventCategory } from '../types/index.ts';
import { CATEGORY_DESCRIPTIONS } from '../utils/format.ts';
import { CATEGORY_THEME } from '../config/categoryTheme.ts';
import { categoryCovers } from '../config/images.ts';

interface ExploreCategoriesSectionProps {
  loading: boolean;
  countByCategory: (cat: EventCategory) => number;
  onSelectCategory: (cat: EventCategory) => void;
}

interface CategoryCardItemProps {
  category: EventCategory;
  count: number;
  loading: boolean;
  onSelect: (cat: EventCategory) => void;
}

function CategoryCardItem({ category, count, loading, onSelect }: CategoryCardItemProps) {
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const theme = CATEGORY_THEME[category];
  const cover = categoryCovers[category];
  const Icon = theme.icon;
  const href = `/events?category=${category.toLowerCase()}`;

  const countLabel = loading ? 'Loading...' : `${count} ${count === 1 ? 'event' : 'events'}`;

  return (
    <a
      href={href}
      aria-label={`View ${theme.label} events`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
          return;
        }
        e.preventDefault();
        onSelect(category);
      }}
      className="group relative h-full flex flex-col bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-1 hover:shadow-lg focus-visible:-translate-y-1 focus-visible:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600"
    >
      {/* Dedicated 16:10 Category Cover Image */}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100 shrink-0">
        {!imgLoaded && !imgError && (
          <div aria-hidden="true" className="absolute inset-0 bg-slate-200 animate-pulse" />
        )}

        {imgError ? (
          <div
            className="w-full h-full flex items-center justify-center"
            style={{ backgroundColor: theme.tint }}
          >
            <Icon className="w-8 h-8" style={{ color: theme.color }} aria-hidden="true" />
          </div>
        ) : (
          <img
            src={cover.src}
            alt={cover.alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgError(true)}
            className={`w-full h-full object-cover transition-[transform,opacity] duration-200 ease-out group-hover:scale-105 group-focus-visible:scale-105 motion-reduce:transform-none ${
              imgLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Subtle bottom readability gradient overlay */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent"
        />

        {/* Top-right floating circular ArrowUpRight affordance */}
        <span
          aria-hidden="true"
          className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full bg-white/95 shadow-sm flex items-center justify-center text-slate-800 transition-[opacity,transform] duration-200 ease-out opacity-100 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-focus-visible:translate-x-0.5 group-focus-visible:-translate-y-0.5"
        >
          <ArrowUpRight className="w-4 h-4" />
        </span>
      </div>

      {/* Card Body (20px padding) */}
      <div className="p-5 flex-1 flex flex-col">
        {/* Category Icon Badge + Pill Tag */}
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: theme.tint, color: theme.color }}
          >
            <Icon className="w-4 h-4" />
          </span>
          <span
            className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold leading-5"
            style={{ backgroundColor: theme.tint, color: theme.color }}
          >
            {theme.label}
          </span>
        </div>

        {/* Plain Title */}
        <h3 className="mt-3.5 font-display text-lg font-bold text-slate-900 leading-snug">
          {theme.label}
        </h3>

        {/* 2-Line Clamped Description */}
        <p className="mt-1.5 text-sm text-slate-600 leading-relaxed line-clamp-2">
          {CATEGORY_DESCRIPTIONS[category]}
        </p>

        {/* Event Count (14px medium slate-600, page sans font, colored dot) */}
        <div className="mt-auto pt-4 flex items-center gap-2 text-sm font-medium text-slate-600">
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: theme.color }}
          />
          <span>{countLabel}</span>
        </div>
      </div>

      {/* 3px Colored Accent Line at Bottom */}
      <div
        aria-hidden="true"
        className="h-[3px] w-full shrink-0"
        style={{ backgroundColor: theme.color }}
      />
    </a>
  );
}

export function ExploreCategoriesSection({
  loading,
  countByCategory,
  onSelectCategory,
}: ExploreCategoriesSectionProps) {
  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-2 pb-14">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Explore by category
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Pick a category to see matching events.
          </p>
        </div>
      </div>

      <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {EVENT_CATEGORIES.map((category) => (
          <CategoryCardItem
            key={category}
            category={category}
            count={countByCategory(category)}
            loading={loading}
            onSelect={onSelectCategory}
          />
        ))}
      </div>
    </section>
  );
}
