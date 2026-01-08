export interface Event {
  eventId: string;
  name: string;
  description: string;
  date: string;
  time: string;
  capacity?: number;
  posterUrl?: string;
  status: 'open' | 'closed';
}

export interface EventRegistration {
  timestamp: string;
  telegramId: string;
  name: string;
  phone: string;
  eventId: string;
  status: 'Registered' | 'Cancelled';
}

export interface Book {
  title: string;
  author: string;
  availability: number;
  category?: string;
  price?: number;
  publisher?: string;
  imageUrl?: string;
}

export interface BookRequest {
  timestamp: string;
  telegramId: string;
  name: string;
  phone: string;
  queryText: string;
  status: 'New' | 'Processed';
}

export interface BookReservation {
  id: string;
  timestamp: string;
  telegramId: string;
  name: string;
  phone: string;
  bookTitle: string;
  bookAuthor: string;
  bookPublisher?: string;
  quantity: number;
  status: 'Active' | 'Completed' | 'Cancelled';
}

export interface Reservation {
  timestamp: string;
  telegramId: string;
  name: string;
  phone: string;
  date: string;
  time: string;
  people: number;
  status: 'Active' | 'Cancelled';
}

export interface BotConfig {
  telegramToken: string;
  googleSheetsId: string; // Main/default sheet ID
  googleSheetsIdBooks?: string; // Optional: separate sheet for books/inventory
  googleSheetsIdEvents?: string; // Optional: separate sheet for events and registrations
  googleSheetsIdReservations?: string; // Optional: separate sheet for table reservations
  googleServiceAccountEmail: string;
  googlePrivateKey: string;
  adminIds: number[];
  welcomeMessage: string;
  reservationLookaheadDays: number;
  telegramChannelUrl?: string; // Telegram channel URL for subscription button
  webhookUrl?: string;
  port?: number;
}

export interface UserSession {
  state: string;
  data?: any;
}


