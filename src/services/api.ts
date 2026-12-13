import type {
  AdminRegistrationRecord,
  AdminStats,
  AdminUserRecord,
  AttendeeRecord,
  CheckInResponse,
  EventAttendanceResponse,
  EventFormData,
  EventItem,
  StudentRegistration,
  StudentTicket,
  User,
} from '../types/index.ts';

const TOKEN_STORAGE_KEY = 'campuspulse_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or iframe privacy exceptions
  }
}

/**
 * Central HTTP helper that attaches the JWT Bearer token and surfaces
 * human-readable error messages returned by the Express API.
 */
async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let data: Record<string, unknown> = {};

  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!response.ok) {
    const message =
      typeof data.error === 'string' && data.error.length > 0
        ? data.error
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return data as T;
}

// =========================================================================
// AUTH API
// =========================================================================

export async function apiSignup(payload: {
  name: string;
  email: string;
  password: string;
  role: 'student' | 'admin';
  department: string;
  year: string;
}): Promise<{ token: string; user: User }> {
  return apiFetch('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiLogin(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: User }> {
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiGetCurrentUser(): Promise<{ user: User }> {
  return apiFetch('/api/auth/me');
}

export async function apiFirebaseSync(payload: {
  idToken: string;
  name?: string;
  role?: 'student' | 'admin';
  department?: string;
  year?: string;
  isNewProfile?: boolean;
}): Promise<{ token: string; user: User }> {
  return apiFetch('/api/auth/firebase-sync', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiUpdateProfile(payload: {
  name: string;
  department: string;
  year: string;
}): Promise<{ user: User }> {
  return apiFetch('/api/auth/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

// =========================================================================
// EVENTS API
// =========================================================================

export async function apiListEvents(filters?: {
  search?: string;
  category?: string;
  date?: string;
  dateRange?: string;
}): Promise<{ events: EventItem[] }> {
  const params = new URLSearchParams();
  if (filters?.search) params.set('search', filters.search);
  if (filters?.category && filters.category !== 'All') params.set('category', filters.category);
  if (filters?.date) params.set('date', filters.date);
  if (filters?.dateRange && filters.dateRange !== 'all') params.set('dateRange', filters.dateRange);

  const query = params.toString();
  return apiFetch(`/api/events${query ? `?${query}` : ''}`);
}

export async function apiGetEvent(eventId: number): Promise<{ event: EventItem }> {
  return apiFetch(`/api/events/${eventId}`);
}

export async function apiCreateEvent(payload: EventFormData): Promise<{ event: EventItem }> {
  return apiFetch('/api/events', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiUpdateEvent(
  eventId: number,
  payload: EventFormData
): Promise<{ event: EventItem }> {
  return apiFetch(`/api/events/${eventId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function apiDeleteEvent(eventId: number): Promise<{ message: string }> {
  return apiFetch(`/api/events/${eventId}`, {
    method: 'DELETE',
  });
}

// =========================================================================
// REGISTRATIONS & ADMIN STATS API
// =========================================================================

export async function apiRegisterForEvent(eventId: number): Promise<{
  message: string;
  registered_count: number;
  seats_left: number;
}> {
  return apiFetch(`/api/events/${eventId}/register`, {
    method: 'POST',
  });
}

export async function apiUnregisterFromEvent(eventId: number): Promise<{
  message: string;
  registered_count: number;
  seats_left: number;
}> {
  return apiFetch(`/api/events/${eventId}/register`, {
    method: 'DELETE',
  });
}

export async function apiGetMyRegistrations(): Promise<{
  registrations: StudentRegistration[];
}> {
  return apiFetch('/api/registrations/me');
}

export async function apiGetEventAttendees(eventId: number): Promise<{
  event: { id: number; title: string; date: string; venue: string; capacity: number };
  attendees: AttendeeRecord[];
}> {
  return apiFetch(`/api/events/${eventId}/registrations`);
}

export async function apiAdminLogin(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: User }> {
  return apiFetch('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiGetAdminStats(): Promise<AdminStats> {
  return apiFetch('/api/admin/stats');
}

export async function apiGetAdminRegistrations(filters?: {
  search?: string;
  category?: string;
  eventId?: number;
}): Promise<{ registrations: AdminRegistrationRecord[] }> {
  const params = new URLSearchParams();
  if (filters?.search) params.set('search', filters.search);
  if (filters?.category && filters.category !== 'All') params.set('category', filters.category);
  if (filters?.eventId && filters.eventId > 0) params.set('eventId', String(filters.eventId));
  const query = params.toString();
  return apiFetch(`/api/admin/registrations${query ? `?${query}` : ''}`);
}

export async function apiDeleteAdminRegistration(
  registrationId: number
): Promise<{ message: string }> {
  return apiFetch(`/api/admin/registrations/${registrationId}`, {
    method: 'DELETE',
  });
}

export async function apiGetAdminUsers(filters?: {
  search?: string;
}): Promise<{ users: AdminUserRecord[] }> {
  const params = new URLSearchParams();
  if (filters?.search) params.set('search', filters.search);
  const query = params.toString();
  return apiFetch(`/api/admin/users${query ? `?${query}` : ''}`);
}

// =========================================================================
// QR TICKETS & ORGANIZER CHECK-IN API
// =========================================================================

export async function apiGetMyTickets(): Promise<{ tickets: StudentTicket[] }> {
  return apiFetch('/api/tickets/me');
}

export async function apiCheckInTicket(payload: {
  eventId: number;
  ticketId: string;
}): Promise<CheckInResponse> {
  return apiFetch('/api/admin/checkin', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiGetEventAttendance(eventId: number): Promise<EventAttendanceResponse> {
  return apiFetch(`/api/admin/events/${eventId}/attendance`);
}
