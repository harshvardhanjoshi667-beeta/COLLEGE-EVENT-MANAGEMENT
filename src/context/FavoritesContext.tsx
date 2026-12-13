import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const FAVORITES_STORAGE_KEY = 'campuspulse_favorite_event_ids';

interface FavoritesContextValue {
  favoriteIds: number[];
  isFavorite: (eventId: number) => boolean;
  toggleFavorite: (eventId: number) => boolean;
  removeFavorite: (eventId: number) => void;
  clearFavorites: () => void;
}

const FavoritesContext = createContext<FavoritesContextValue | null>(null);

function readStoredFavorites(): number[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = new Set<number>();
    for (const item of parsed) {
      const num = Number(item);
      if (Number.isInteger(num) && num > 0) {
        unique.add(num);
      }
    }
    return Array.from(unique);
  } catch {
    return [];
  }
}

export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const [favoriteIds, setFavoriteIds] = useState<number[]>(readStoredFavorites);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favoriteIds));
    } catch {
      // Ignore storage quota or private-mode errors; local React state still works
    }
  }, [favoriteIds]);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const isFavorite = useCallback(
    (eventId: number) => favoriteSet.has(eventId),
    [favoriteSet]
  );

  const toggleFavorite = useCallback((eventId: number): boolean => {
    let nextStarred = false;
    setFavoriteIds((prev) => {
      if (prev.includes(eventId)) {
        nextStarred = false;
        return prev.filter((id) => id !== eventId);
      }
      nextStarred = true;
      return [eventId, ...prev];
    });
    return nextStarred;
  }, []);

  const removeFavorite = useCallback((eventId: number) => {
    setFavoriteIds((prev) => prev.filter((id) => id !== eventId));
  }, []);

  const clearFavorites = useCallback(() => {
    setFavoriteIds([]);
  }, []);

  const value = useMemo<FavoritesContextValue>(
    () => ({
      favoriteIds,
      isFavorite,
      toggleFavorite,
      removeFavorite,
      clearFavorites,
    }),
    [favoriteIds, isFavorite, toggleFavorite, removeFavorite, clearFavorites]
  );

  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites(): FavoritesContextValue {
  const ctx = useContext(FavoritesContext);
  if (!ctx) {
    throw new Error('useFavorites must be used inside a FavoritesProvider');
  }
  return ctx;
}
