import { Cpu, Music, Trophy, Wrench, type LucideIcon } from 'lucide-react';
import { EVENT_CATEGORIES, type EventCategory } from '../types/index.ts';

export interface CategoryThemeEntry {
  label: EventCategory;
  color: string;
  tint: string;
  icon: LucideIcon;
}

/**
 * Single source of truth for category brand colors, soft tints, icons, and labels
 * across CampusPulse (Home category cards, Calendar, Event cards, Events page, Dashboards).
 */
export const CATEGORY_THEME: Record<EventCategory, CategoryThemeEntry> = {
  Technical: {
    label: 'Technical',
    color: '#2563EB',
    tint: '#DBEAFE',
    icon: Cpu,
  },
  Cultural: {
    label: 'Cultural',
    color: '#7C3AED',
    tint: '#EDE9FE',
    icon: Music,
  },
  Sports: {
    label: 'Sports',
    color: '#EA580C',
    tint: '#FFEDD5',
    icon: Trophy,
  },
  Workshops: {
    label: 'Workshops',
    color: '#16A34A',
    tint: '#DCFCE7',
    icon: Wrench,
  },
};

export const ALL_CATEGORY_COLOR = '#0F172A';

export function getCategoryTheme(category: EventCategory): CategoryThemeEntry {
  return CATEGORY_THEME[category];
}

/**
 * Case-insensitive parser for URL query parameters like ?category=technical.
 */
export function parseCategoryParam(raw: string | null | undefined): EventCategory | 'All' {
  if (!raw) return 'All';
  const normalized = raw.trim().toLowerCase();
  const matched = EVENT_CATEGORIES.find((cat) => cat.toLowerCase() === normalized);
  return matched ?? 'All';
}

/**
 * Reads the ?category= query parameter directly from window.location.search (or a provided search string).
 */
export function getCategoryFromSearch(search?: string): EventCategory | 'All' {
  const query =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!query) return 'All';
  const params = new URLSearchParams(query);
  return parseCategoryParam(params.get('category'));
}
