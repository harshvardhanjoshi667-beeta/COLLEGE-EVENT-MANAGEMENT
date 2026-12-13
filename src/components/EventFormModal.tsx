import React, { useEffect, useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import {
  EVENT_CATEGORIES,
  type EventCategory,
  type EventFormData,
  type EventItem,
} from '../types/index.ts';
import { CATEGORY_IMAGES } from '../utils/format.ts';

interface EventFormModalProps {
  isOpen: boolean;
  editingEvent: EventItem | null;
  onClose: () => void;
  onSubmit: (data: EventFormData) => Promise<void>;
}

function getDefaultDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function EventFormModal({
  isOpen,
  editingEvent,
  onClose,
  onSubmit,
}: EventFormModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EventCategory>('Technical');
  const [date, setDate] = useState(getDefaultDate());
  const [time, setTime] = useState('10:00 AM');
  const [venue, setVenue] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [capacity, setCapacity] = useState('60');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState(CATEGORY_IMAGES.Technical);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingEvent) {
      setTitle(editingEvent.title);
      setCategory(editingEvent.category);
      setDate(editingEvent.date);
      setTime(editingEvent.time);
      setVenue(editingEvent.venue);
      setOrganizer(editingEvent.organizer);
      setCapacity(String(editingEvent.capacity));
      setDescription(editingEvent.description);
      setImageUrl(editingEvent.image_url || CATEGORY_IMAGES[editingEvent.category]);
    } else {
      setTitle('');
      setCategory('Technical');
      setDate(getDefaultDate());
      setTime('10:00 AM');
      setVenue('');
      setOrganizer('');
      setCapacity('60');
      setDescription('');
      setImageUrl(CATEGORY_IMAGES.Technical);
    }
    setError('');
  }, [isOpen, editingEvent]);

  if (!isOpen) return null;

  const handleCategoryChange = (nextCategory: EventCategory) => {
    const prevDefault = CATEGORY_IMAGES[category];
    setCategory(nextCategory);
    if (imageUrl === prevDefault) {
      setImageUrl(CATEGORY_IMAGES[nextCategory]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const parsedCapacity = Number(capacity);
    if (title.trim().length < 3) {
      setError('Event title must be at least 3 characters.');
      return;
    }
    if (description.trim().length < 15) {
      setError('Please write a description of at least 15 characters.');
      return;
    }
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1) {
      setError('Seat capacity must be a positive whole number.');
      return;
    }
    if (editingEvent && parsedCapacity < editingEvent.registered_count) {
      setError(
        `Capacity cannot be smaller than the ${editingEvent.registered_count} students already registered.`
      );
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        title: title.trim(),
        category,
        date,
        time: time.trim(),
        venue: venue.trim(),
        organizer: organizer.trim(),
        capacity: parsedCapacity,
        description: description.trim(),
        image_url: imageUrl.trim() || CATEGORY_IMAGES[category],
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save event.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl my-8 overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 id="event-modal-title" className="font-display text-lg font-bold text-slate-900">
            {editingEvent ? 'Edit Event' : 'Create New Event'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="event-title" className="block text-sm font-medium text-slate-700 mb-1.5">
                Event Title
              </label>
              <input
                id="event-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Spring Robotics & AI Demo Day"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor="event-category" className="block text-sm font-medium text-slate-700 mb-1.5">
                Category
              </label>
              <select
                id="event-category"
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as EventCategory)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              >
                {EVENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="event-capacity" className="block text-sm font-medium text-slate-700 mb-1.5">
                Maximum Seats
              </label>
              <input
                id="event-capacity"
                type="number"
                min={editingEvent ? Math.max(1, editingEvent.registered_count) : 1}
                max={5000}
                required
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor="event-date" className="block text-sm font-medium text-slate-700 mb-1.5">
                Date
              </label>
              <input
                id="event-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor="event-time" className="block text-sm font-medium text-slate-700 mb-1.5">
                Time
              </label>
              <input
                id="event-time"
                type="text"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
                placeholder="e.g., 02:30 PM"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor="event-venue" className="block text-sm font-medium text-slate-700 mb-1.5">
                Venue
              </label>
              <input
                id="event-venue"
                type="text"
                required
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="e.g., Main Auditorium"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div>
              <label htmlFor="event-organizer" className="block text-sm font-medium text-slate-700 mb-1.5">
                Organizer / Club
              </label>
              <input
                id="event-organizer"
                type="text"
                required
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                placeholder="e.g., ACM Student Chapter"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="event-description" className="block text-sm font-medium text-slate-700 mb-1.5">
                Description
              </label>
              <textarea
                id="event-description"
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the agenda, prerequisites, speakers, or what students should bring."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 resize-y"
              />
            </div>

            <div className="sm:col-span-2">
              <span className="block text-sm font-medium text-slate-700 mb-2">
                Cover Image Theme
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {EVENT_CATEGORIES.map((preset) => {
                  const presetUrl = CATEGORY_IMAGES[preset];
                  const selected = imageUrl === presetUrl;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setImageUrl(presetUrl)}
                      className={`p-1.5 rounded-lg border text-left transition-colors ${
                        selected
                          ? 'border-blue-700 bg-blue-50/70'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <img
                        src={presetUrl}
                        alt={`${preset} cover preview`}
                        referrerPolicy="no-referrer"
                        className="w-full aspect-[4/3] object-cover rounded"
                      />
                      <span className="block mt-1 text-xs font-medium text-slate-700 text-center">
                        {preset}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingEvent ? 'Save Changes' : 'Publish Event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
