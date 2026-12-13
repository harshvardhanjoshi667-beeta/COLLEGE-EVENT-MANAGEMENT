export type EventCategory = 'Technical' | 'Cultural' | 'Sports' | 'Workshops';

export const EVENT_CATEGORIES: EventCategory[] = [
  'Technical',
  'Cultural',
  'Sports',
  'Workshops',
];

export interface User {
  id: number;
  name: string;
  email: string;
  role: 'student' | 'admin';
  department: string;
  year: string;
  created_at: string;
  firebase_uid?: string | null;
}

export interface EventItem {
  id: number;
  title: string;
  description: string;
  category: EventCategory;
  date: string; // YYYY-MM-DD
  time: string; // e.g., 10:00 AM
  venue: string;
  organizer: string;
  capacity: number;
  registered_count: number;
  seats_left: number;
  image_url: string;
  created_by: number | null;
  created_at: string;
  updated_at: string;
  is_registered: boolean;
}

export interface StudentRegistration {
  registration_id: number;
  registered_at: string;
  event_id: number;
  title: string;
  description: string;
  category: EventCategory;
  date: string;
  time: string;
  venue: string;
  organizer: string;
  capacity: number;
  registered_count: number;
  seats_left: number;
  image_url: string;
}

export interface AttendeeRecord {
  registration_id: number;
  registered_at: string;
  user_id: number;
  name: string;
  email: string;
  department: string;
  year: string;
}

export interface AdminRegistrationRecord {
  registration_id: number;
  registered_at: string;
  event_id: number;
  event_title: string;
  event_category: EventCategory;
  event_date: string;
  event_time: string;
  event_venue: string;
  event_capacity: number;
  user_id: number;
  student_name: string;
  student_email: string;
  student_department: string;
  student_year: string;
}

export interface AdminUserRecord {
  id: number;
  name: string;
  email: string;
  role: 'student' | 'admin';
  department: string;
  year: string;
  created_at: string;
  firebase_uid?: string | null;
  registration_count: number;
}

export interface MonthlyBreakdownPoint {
  month: string;
  label: string;
  shortLabel: string;
  registrations: number;
  signups: number;
}

export interface EventPopularityPoint {
  event_id: number;
  title: string;
  category: EventCategory;
  registrations: number;
  capacity: number;
  fill_rate: number;
}

export interface AdminStats {
  totalEvents: number;
  upcomingEvents: number;
  totalRegistrations: number;
  totalStudents: number;
  newRegistrations24h: number;
  newUsers24h: number;
  totalCapacity: number;
  categoryBreakdown: Array<{
    category: EventCategory;
    event_count: number;
    registration_count: number;
    total_capacity?: number;
  }>;
  monthlyBreakdown: MonthlyBreakdownPoint[];
  eventPopularity: EventPopularityPoint[];
}

export interface EventFormData {
  title: string;
  description: string;
  category: EventCategory;
  date: string;
  time: string;
  venue: string;
  organizer: string;
  capacity: number;
  image_url: string;
}

export type TicketStatus = 'valid' | 'checked_in' | 'cancelled';

export interface StudentTicket {
  id: string; // UUID
  eventId: number;
  studentId: number;
  studentName: string;
  studentEmail: string;
  status: TicketStatus;
  createdAt: string;
  checkedInAt: string | null;
  checkedInBy: number | null;
  checkedInByName: string | null;
  eventTitle: string;
  eventCategory: EventCategory;
  eventDate: string;
  eventTime: string;
  eventVenue: string;
  eventOrganizer: string;
}

export type CheckInOutcome =
  | 'checked_in'
  | 'already_checked_in'
  | 'wrong_event'
  | 'cancelled'
  | 'invalid';

export interface CheckInResponse {
  outcome: CheckInOutcome;
  message: string;
  detail: string;
  ticketId: string;
  studentName?: string;
  studentEmail?: string;
  checkedInAt?: string | null;
  checkedInByName?: string | null;
  ticketEventTitle?: string;
}

export interface EventAttendanceAttendee {
  ticketId: string;
  eventId: number;
  studentId: number;
  studentName: string;
  studentEmail: string;
  department: string;
  year: string;
  status: TicketStatus;
  createdAt: string;
  checkedInAt: string | null;
  checkedInBy: number | null;
  checkedInByName: string | null;
}

export interface EventAttendanceResponse {
  event: {
    id: number;
    title: string;
    category: EventCategory;
    date: string;
    time: string;
    venue: string;
    capacity: number;
  };
  summary: {
    checkedInCount: number;
    registeredCount: number;
    cancelledCount: number;
    checkInRate: number;
  };
  recentCheckIns: EventAttendanceAttendee[];
  attendees: EventAttendanceAttendee[];
}

export type AppRoute =
  | { name: 'home' }
  | { name: 'events'; category?: EventCategory | 'All' }
  | { name: 'event-detail'; eventId: number }
  | { name: 'dashboard' }
  | { name: 'admin-portal' }
  | { name: 'auth'; mode?: 'login' | 'signup'; redirectEventId?: number };
