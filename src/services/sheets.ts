import { google } from 'googleapis';
import { config } from '../config';
import { Event, EventRegistration, Book, BookRequest, Reservation, BookReservation } from '../types';

export class SheetsService {
  private sheets: any;
  private spreadsheetId: string;
  private spreadsheetIdBooks: string;
  private spreadsheetIdEvents: string;
  private spreadsheetIdReservations: string;
  private initializationPromise: Promise<void> | null = null;
  
  // Caching for performance
  private eventsCache: Event[] | null = null;
  private eventsCacheTime: number = 0;
  private readonly EVENTS_CACHE_TTL = 10000; // 10 seconds cache for events
  
  private booksCache: Book[] | null = null;
  private booksCacheTime: number = 0;
  private readonly BOOKS_CACHE_TTL = 30000; // 30 seconds cache for books

  constructor() {
    this.spreadsheetId = config.googleSheetsId;
    // Use separate sheet IDs if provided, otherwise fall back to main sheet ID
    this.spreadsheetIdBooks = config.googleSheetsIdBooks || config.googleSheetsId;
    this.spreadsheetIdEvents = config.googleSheetsIdEvents || config.googleSheetsId;
    this.spreadsheetIdReservations = config.googleSheetsIdReservations || config.googleSheetsId;
  }

  private async initializeSheets() {
    if (this.sheets) return;
    
    if (this.initializationPromise) {
      await this.initializationPromise;
      return;
    }

    this.initializationPromise = (async () => {
      const auth = new google.auth.JWT(
        config.googleServiceAccountEmail,
        undefined,
        config.googlePrivateKey,
        ['https://www.googleapis.com/auth/spreadsheets']
      );

      this.sheets = google.sheets({ version: 'v4', auth });
    })();

    await this.initializationPromise;
  }

  private async ensureInitialized() {
    await this.initializeSheets();
    if (!this.sheets) {
      throw new Error('Google Sheets API not initialized');
    }
  }

  // Helper function to normalize text for matching (remove punctuation, normalize spaces)
  private normalizeForMatch(str: string): string {
    return str
      .toLowerCase()
      .trim()
      .replace(/[.,;:!?]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Helper function to check if a part matches a field (using word-by-word matching for better flexibility)
  private partMatchesField(part: string, field: string): boolean {
    if (!part || !field) return false;
    
    const partLower = part.toLowerCase().trim();
    const fieldLower = field.toLowerCase().trim();
    
    if (partLower.length === 0 || fieldLower.length === 0) return false;
    
    // Direct substring match
    if (fieldLower.includes(partLower)) {
      return true;
    }
    
    // Normalized match (handle punctuation differences)
    const normalizedPart = this.normalizeForMatch(part);
    const normalizedField = this.normalizeForMatch(field);
    if (normalizedField.includes(normalizedPart)) {
      return true;
    }
    
    // Word-by-word matching: check if significant words from part are in field
    const partWords = partLower.split(/\s+/).filter(w => w.length > 2); // Words longer than 2 chars
    if (partWords.length > 0) {
      // Check if at least half of the words match (more flexible)
      const matchingWords = partWords.filter(word => fieldLower.includes(word));
      // Match if at least half of words match, or if it's a short query (1-2 words) and at least one matches
      if (matchingWords.length >= Math.ceil(partWords.length / 2) || 
          (partWords.length <= 2 && matchingWords.length > 0)) {
        return true;
      }
    }
    
    // Also check reverse: if field contains significant words from part
    const fieldWords = fieldLower.split(/\s+/).filter(w => w.length > 2);
    if (fieldWords.length > 0) {
      const matchingFieldWords = fieldWords.filter(word => partLower.includes(word));
      if (matchingFieldWords.length >= Math.ceil(fieldWords.length / 2) ||
          (fieldWords.length <= 2 && matchingFieldWords.length > 0)) {
        return true;
      }
    }
    
    return false;
  }

  // Improved search function that handles multi-part queries
  private matchesBook(book: Book, query: string): boolean {
    const title = (book.title || '').toLowerCase().trim();
    const author = (book.author || '').toLowerCase().trim();
    const publisher = (book.publisher || '').toLowerCase().trim();
    const queryLower = query.toLowerCase().trim();
    
    // First, try simple match: check if entire query matches any field
    if (title.includes(queryLower) || author.includes(queryLower) || publisher.includes(queryLower)) {
      return true;
    }
    
    // Also try normalized match (remove punctuation for better matching)
    const normalizedQuery = this.normalizeForMatch(queryLower);
    const normalizedTitle = this.normalizeForMatch(title);
    const normalizedAuthor = this.normalizeForMatch(author);
    const normalizedPublisher = this.normalizeForMatch(publisher);
    
    if (normalizedTitle.includes(normalizedQuery) || 
        normalizedAuthor.includes(normalizedQuery) || 
        normalizedPublisher.includes(normalizedQuery)) {
      return true;
    }
    
    // If query contains comma or tab, split it into parts
    if (query.includes(',') || query.includes('\t')) {
      const parts = query
        .split(/[,\t]+/)
        .map(part => part.trim())
        .filter(part => part.length > 0);
      
      if (parts.length > 1) {
        // Check which parts match which fields
        const titleMatches: string[] = [];
        const authorMatches: string[] = [];
        const publisherMatches: string[] = [];
        
        for (const part of parts) {
          if (this.partMatchesField(part, book.title || '')) {
            titleMatches.push(part);
          }
          if (this.partMatchesField(part, book.author || '')) {
            authorMatches.push(part);
          }
          if (book.publisher && this.partMatchesField(part, book.publisher)) {
            publisherMatches.push(part);
          }
        }
        
        // Match if:
        // 1. We have both title and author matches (different parts matched different fields)
        // 2. OR all parts matched at least one field (flexible)
        // 3. OR at least one part matched title and one matched author (even if same part)
        const hasTitleMatch = titleMatches.length > 0;
        const hasAuthorMatch = authorMatches.length > 0;
        const allPartsMatched = parts.every(part => 
          titleMatches.includes(part) || authorMatches.includes(part) || publisherMatches.includes(part)
        );
        
        if ((hasTitleMatch && hasAuthorMatch) || allPartsMatched) {
          return true;
        }
      }
    }
    
    // Also try searching each word separately (for queries without separators)
    const words = queryLower.split(/\s+/).filter(w => w.length > 2); // Only words longer than 2 chars
    if (words.length > 1) {
      // Check if at least some words match title and some match author
      let titleWordMatches = 0;
      let authorWordMatches = 0;
      
      for (const word of words) {
        if (title.includes(word)) {
          titleWordMatches++;
        }
        if (author.includes(word)) {
          authorWordMatches++;
        }
      }
      
      // If we have matches in both title and author, it's likely a match
      if (titleWordMatches > 0 && authorWordMatches > 0) {
        return true;
      }
    }
    
    return false;
  }

  // Inventory operations
  async searchBooks(query: string): Promise<Book[]> {
    await this.ensureInitialized();
    
    // Check cache first
    const now = Date.now();
    if (this.booksCache && (now - this.booksCacheTime) < this.BOOKS_CACHE_TTL) {
      // Filter cached books by query using improved matching
      const matchedBooks = this.booksCache.filter(book => this.matchesBook(book, query));
      console.log(`Using cache for query "${query}", found ${matchedBooks.length} matches`);
      if (matchedBooks.length > 0 && matchedBooks.length <= 5) {
        matchedBooks.forEach((book, idx) => {
          console.log(`  ${idx + 1}. "${book.title}" by ${book.author}, availability: ${book.availability}`);
        });
      }
      return matchedBooks;
    }
    
    try {
      // Get more columns to cover all possible fields (including Цена)
      const response = await this.sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetIdBooks,
        range: 'Inventory!A:R', // Covering all columns: Название through Цена
      });

      const rows = response.data.values || [];
      console.log(`Inventory sheet has ${rows.length} rows`);
      if (rows.length > 0) {
        console.log(`First row: ${JSON.stringify(rows[0])}`);
      }
      if (rows.length > 1) {
        console.log(`Second row (headers): ${JSON.stringify(rows[1])}`);
      }
      
      if (rows.length < 2) {
        console.log('Inventory sheet has less than 2 rows, returning empty array');
        return []; // Need at least header row (row 1) and data row (row 2)
      }

      // Headers are in the second row (index 1) - first row might be date or empty
      const headers = rows[1];
      console.log('Inventory headers found:', headers);
      
      // Trim whitespace from headers for matching (headers may have trailing spaces)
      const trimmedHeaders = headers.map((h: string) => (h || '').toString().trim());
      console.log('Trimmed headers:', trimmedHeaders);
      
      const books: Book[] = [];

      // Find column indices using Russian column names (with trimmed comparison)
      const titleIdx = trimmedHeaders.indexOf('Название');
      const authorIdx = trimmedHeaders.indexOf('Автор');
      
      console.log(`Title index: ${titleIdx}, Author index: ${authorIdx}`);
      console.log(`All headers: ${trimmedHeaders.join(' | ')}`);
      
      if (titleIdx === -1 || authorIdx === -1) {
        const errorMsg = `Required columns (Название, Автор) not found in Inventory sheet. Found headers: ${trimmedHeaders.join(', ')}`;
        console.error(errorMsg);
        throw new Error(errorMsg);
      }
      
      // Use trimmed headers for all index lookups
      const availabilityIdx = trimmedHeaders.indexOf('Наличие');
      const categoryIdx = trimmedHeaders.indexOf('Жанр/полка'); // Using Жанр/полка as category
      const priceIdx = trimmedHeaders.indexOf('Цена');
      const publisherIdx = trimmedHeaders.indexOf('Поставщик'); // Using Поставщик as publisher
      const descriptionIdx = trimmedHeaders.indexOf('Описание');

      // Start from row 2 (index 2) since row 0 might be empty and row 1 is headers
      for (let i = 2; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.length === 0) continue; // Skip empty rows
        
        // Parse availability - handle various formats (spaces, non-digit characters, etc.)
        let availability = 0;
        if (availabilityIdx !== -1 && row[availabilityIdx] !== undefined && row[availabilityIdx] !== null) {
          const rawValue = row[availabilityIdx];
          const availStr = rawValue.toString().trim();
          
          // Try multiple parsing strategies
          // Strategy 1: Remove all non-digit characters
          const cleaned = availStr.replace(/[^\d]/g, '');
          if (cleaned.length > 0) {
            const parsed = parseInt(cleaned, 10);
            if (!isNaN(parsed) && parsed >= 0) {
              availability = parsed;
            }
          }
          
          // Strategy 2: If still 0, try to find first number in string
          if (availability === 0 && availStr.length > 0) {
            const numberMatch = availStr.match(/\d+/);
            if (numberMatch) {
              const parsed = parseInt(numberMatch[0], 10);
              if (!isNaN(parsed) && parsed >= 0) {
                availability = parsed;
              }
            }
          }
          
          // Debug log for problematic cases (first few rows or when availability seems wrong)
          if (i <= 5 || (availStr && availStr.length > 0 && availability === 0 && /[1-9]/.test(availStr))) {
            console.log(`Row ${i}: availability raw="${rawValue}", string="${availStr}", cleaned="${cleaned}", final=${availability}`);
          }
        }

        books.push({
          title: (row[titleIdx] || '').toString().trim(),
          author: (row[authorIdx] || '').toString().trim(),
          availability: availability,
          category: categoryIdx !== -1 ? row[categoryIdx] : undefined,
          price: priceIdx !== -1 && row[priceIdx] ? parseFloat(row[priceIdx].toString().replace(',', '.')) : undefined,
          publisher: publisherIdx !== -1 ? row[publisherIdx] : undefined,
          imageUrl: undefined, // No image URL column in your structure
        });
      }

      // Update cache with all books (not filtered)
      this.booksCache = books;
      this.booksCacheTime = now;
      
      // Return filtered results using improved matching
      const matchedBooks = books.filter(book => {
        const matches = this.matchesBook(book, query);
        // Log details for matched books to debug availability parsing
        if (matches) {
          // Find the original row to see raw availability value
          const bookIndex = books.findIndex(b => b.title === book.title && b.author === book.author);
          if (bookIndex >= 0) {
            const originalRowIndex = bookIndex + 2; // +2 because we start from index 2
            if (originalRowIndex < rows.length && availabilityIdx !== -1) {
              const rawAvailability = rows[originalRowIndex][availabilityIdx];
              if (rawAvailability !== undefined && rawAvailability !== null) {
                console.log(`Match found: "${book.title}" - raw availability value: "${rawAvailability}" (type: ${typeof rawAvailability}), parsed: ${book.availability}`);
              }
            }
          }
        }
        return matches;
      });
      
      // Log first few matches for debugging
      if (matchedBooks.length > 0 && matchedBooks.length <= 5) {
        console.log(`Found ${matchedBooks.length} matching books for query "${query}":`);
        matchedBooks.forEach((book, idx) => {
          console.log(`  ${idx + 1}. "${book.title}" by ${book.author}, availability: ${book.availability}`);
        });
      } else if (matchedBooks.length > 5) {
        console.log(`Found ${matchedBooks.length} matching books (showing first 3):`);
        matchedBooks.slice(0, 3).forEach((book, idx) => {
          console.log(`  ${idx + 1}. "${book.title}" by ${book.author}, availability: ${book.availability}`);
        });
      }
      
      return matchedBooks;
    } catch (error) {
      console.error('Error searching books:', error);
      throw error;
    }
  }

  // Event operations
  async getEvents(forceRefresh: boolean = false): Promise<Event[]> {
    await this.ensureInitialized();
    
    // Check cache first
    const now = Date.now();
    if (!forceRefresh && this.eventsCache && (now - this.eventsCacheTime) < this.EVENTS_CACHE_TTL) {
      return this.eventsCache;
    }
    
    try {
      const response = await this.sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetIdEvents,
        range: 'Event List!A:H',
      });

      const rows = response.data.values || [];
      if (rows.length === 0) return [];

      const headers = rows[0];
      const events: Event[] = [];

      const eventIdIdx = headers.indexOf('Event ID');
      const nameIdx = headers.indexOf('Name');
      const descriptionIdx = headers.indexOf('Description');
      const dateIdx = headers.indexOf('Date');
      const timeIdx = headers.indexOf('Time');
      const capacityIdx = headers.indexOf('Capacity');
      const posterUrlIdx = headers.indexOf('Poster URL');
      const statusIdx = headers.indexOf('Status');

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const status = (row[statusIdx] || 'open').toLowerCase();
        
        if (status === 'open') {
          events.push({
            eventId: row[eventIdIdx] || '',
            name: row[nameIdx] || '',
            description: row[descriptionIdx] || '',
            date: row[dateIdx] || '',
            time: row[timeIdx] || '',
            capacity: row[capacityIdx] ? parseInt(row[capacityIdx]) : undefined,
            posterUrl: row[posterUrlIdx],
            status: status as 'open' | 'closed',
          });
        }
      }

      // Update cache
      this.eventsCache = events;
      this.eventsCacheTime = now;

      return events;
    } catch (error) {
      console.error('Error getting events:', error);
      throw error;
    }
  }
  
  // Invalidate events cache (call after creating/updating/deleting events)
  invalidateEventsCache(): void {
    this.eventsCache = null;
    this.eventsCacheTime = 0;
  }

  async getEventById(eventId: string): Promise<Event | null> {
    await this.ensureInitialized();
    const events = await this.getEvents();
    return events.find(e => e.eventId === eventId) || null;
  }

  async createEvent(event: Omit<Event, 'status'> & { status?: 'open' | 'closed' }): Promise<void> {
    await this.ensureInitialized();
    try {
      // Check if event already exists
      const existingEvent = await this.getEventById(event.eventId);
      if (existingEvent) {
        throw new Error(`Event with ID "${event.eventId}" already exists`);
      }

      const values = [[
        event.eventId,
        event.name,
        event.description || '',
        event.date || '',
        event.time || '',
        event.capacity ? String(event.capacity) : '',
        event.posterUrl || '',
        event.status || 'open',
      ]];

      await this.sheets.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetIdEvents,
        range: 'Event List!A:H',
        valueInputOption: 'RAW',
        requestBody: { values },
      });
      
      // Invalidate cache after creating event
      this.invalidateEventsCache();
    } catch (error) {
      console.error('Error creating event:', error);
      throw error;
    }
  }

  async getEventRegistrations(eventId: string): Promise<EventRegistration[]> {
    await this.ensureInitialized();
    try {
      // First, get the event to match by name
      const event = await this.getEventById(eventId);
      if (!event) {
        return []; // Event doesn't exist
      }

      const response = await this.sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetIdEvents,
        range: 'Event Registrations!A:F',
      });

      const rows = response.data.values || [];
      if (rows.length === 0) return [];

      const headers = rows[0];
      const registrations: EventRegistration[] = [];

      // Column order: id, name, last_name, phone, tg_id, event_name
      const idIdx = headers.indexOf('id');
      const nameIdx = headers.indexOf('name');
      const lastNameIdx = headers.indexOf('last_name');
      const phoneIdx = headers.indexOf('phone');
      const telegramIdIdx = headers.indexOf('tg_id');
      const eventNameIdx = headers.indexOf('event_name');

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const eventName = (row[eventNameIdx] || '').toString().trim();
        
        // Match by event name (event_name in sheet matches event.name)
        // Also check eventId as fallback
        if (eventName && (
          eventName.toLowerCase() === event.name.toLowerCase() ||
          eventName.toLowerCase() === eventId.toLowerCase()
        )) {
          const firstName = (row[nameIdx] || '').toString().trim();
          const lastName = (row[lastNameIdx] || '').toString().trim();
          const fullName = `${firstName} ${lastName}`.trim() || firstName || lastName;
          
          registrations.push({
            timestamp: new Date().toISOString(), // No timestamp column, use current time
            telegramId: (row[telegramIdIdx] || '').toString().trim(),
            name: fullName,
            phone: (row[phoneIdx] || '').toString().trim(),
            eventId: eventId,
            status: 'Registered', // Assume registered if in the list
          });
        }
      }

      return registrations;
    } catch (error) {
      console.error('Error getting event registrations:', error);
      throw error;
    }
  }

  async registerForEvent(registration: Omit<EventRegistration, 'timestamp'>): Promise<void> {
    await this.ensureInitialized();
    try {
      // Get event name from eventId
      const event = await this.getEventById(registration.eventId);
      const eventName = event?.name || registration.eventId;
      
      // Split name into first and last name
      const nameParts = registration.name.trim().split(/\s+/);
      const firstName = nameParts[0] || '';
      const lastName = nameParts.slice(1).join(' ') || '';
      
      // Column order: id, name, last_name, phone, tg_id, event_name
      // Generate a simple ID (timestamp-based or sequential)
      const id = Date.now().toString();
      
      const values = [[
        id,
        firstName,
        lastName,
        registration.phone,
        registration.telegramId,
        eventName,
      ]];

      await this.sheets.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetIdEvents,
        range: 'Event Registrations!A:F',
        valueInputOption: 'RAW',
        requestBody: { values },
      });
    } catch (error) {
      console.error('Error registering for event:', error);
      throw error;
    }
  }

  async getUserEventRegistrations(telegramIdOrUsername: string | number): Promise<EventRegistration[]> {
    await this.ensureInitialized();
    try {
      // Convert to string and normalize (handle both ID and username)
      const searchValue = typeof telegramIdOrUsername === 'number' 
        ? `user_${telegramIdOrUsername}` 
        : telegramIdOrUsername.startsWith('@') 
          ? telegramIdOrUsername 
          : `@${telegramIdOrUsername}`;
      
      // Also check for user_ID format as fallback
      const fallbackValue = typeof telegramIdOrUsername === 'number' 
        ? String(telegramIdOrUsername) 
        : undefined;
      
      const response = await this.sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetIdEvents,
        range: 'Event Registrations!A:F',
      });

      const rows = response.data.values || [];
      if (rows.length === 0) return [];

      const headers = rows[0];
      const registrations: EventRegistration[] = [];

      // Column order: id, name, last_name, phone, tg_id, event_name
      const idIdx = headers.indexOf('id');
      const nameIdx = headers.indexOf('name');
      const lastNameIdx = headers.indexOf('last_name');
      const phoneIdx = headers.indexOf('phone');
      const telegramIdIdx = headers.indexOf('tg_id');
      const eventNameIdx = headers.indexOf('event_name');

      // Get all events to map event names to eventIds
      const allEvents = await this.getEvents();
      const eventNameToIdMap = new Map(allEvents.map(e => [e.name.toLowerCase(), e.eventId]));

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const rowTelegramId = (row[telegramIdIdx] || '').toString().trim();
        
        // Match by username (with @) or user_ID format
        if (rowTelegramId === searchValue || (fallbackValue && rowTelegramId === fallbackValue)) {
          const firstName = (row[nameIdx] || '').toString().trim();
          const lastName = (row[lastNameIdx] || '').toString().trim();
          const fullName = `${firstName} ${lastName}`.trim() || firstName || lastName;
          const eventName = (row[eventNameIdx] || '').toString().trim();
          
          // Try to find eventId from event name
          const eventId = eventNameToIdMap.get(eventName.toLowerCase()) || eventName;
          
          registrations.push({
            timestamp: new Date().toISOString(), // No timestamp column
            telegramId: rowTelegramId,
            name: fullName,
            phone: (row[phoneIdx] || '').toString().trim(),
            eventId: eventId,
            status: 'Registered', // Assume registered if in the list
          });
        }
      }

      return registrations;
    } catch (error) {
      console.error('Error getting user registrations:', error);
      throw error;
    }
  }

  async cancelEventRegistration(telegramIdOrUsername: string | number, eventId: string): Promise<void> {
    await this.ensureInitialized();
    try {
      // Get event name from eventId
      const event = await this.getEventById(eventId);
      const eventName = event?.name || eventId;
      
      // Normalize search value (handle both ID and username)
      const searchValue = typeof telegramIdOrUsername === 'number' 
        ? `user_${telegramIdOrUsername}` 
        : telegramIdOrUsername.startsWith('@') 
          ? telegramIdOrUsername 
          : `@${telegramIdOrUsername}`;
      
      // Also check for user_ID format as fallback
      const fallbackValue = typeof telegramIdOrUsername === 'number' 
        ? String(telegramIdOrUsername) 
        : undefined;
      
      const response = await this.sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetIdEvents,
        range: 'Event Registrations!A:F',
      });

      const rows = response.data.values || [];
      if (rows.length === 0) return;

      const headers = rows[0];
      const telegramIdIdx = headers.indexOf('tg_id');
      const eventNameIdx = headers.indexOf('event_name');

      // Since there's no status column, we'll need to delete the row or mark it somehow
      // For now, we'll delete the row by clearing it
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const rowTelegramId = (row[telegramIdIdx] || '').toString().trim();
        const rowEventName = (row[eventNameIdx] || '').toString().trim();

        // Match by username (with @) or user_ID format, and event name
        if ((rowTelegramId === searchValue || (fallbackValue && rowTelegramId === fallbackValue)) 
            && rowEventName.toLowerCase() === eventName.toLowerCase()) {
          // Clear the entire row by setting all cells to empty
          const range = `Event Registrations!A${i + 1}:F${i + 1}`;
          await this.sheets.spreadsheets.values.update({
            spreadsheetId: this.spreadsheetIdEvents,
            range,
            valueInputOption: 'RAW',
            requestBody: { values: [['', '', '', '', '', '']] },
          });
          break;
        }
      }
    } catch (error) {
      console.error('Error cancelling registration:', error);
      throw error;
    }
  }

  // Book request operations
  async createBookRequest(request: Omit<BookRequest, 'timestamp'>): Promise<void> {
    await this.ensureInitialized();
    try {
      const timestamp = new Date().toISOString();
      const values = [[
        timestamp,
        request.telegramId,
        request.name,
        request.phone,
        request.queryText,
        request.status,
      ]];

      // Book requests are in the same file as events/reservations, not in books file
      await this.sheets.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetIdEvents, // Same file as events/reservations
        range: 'Book requests!A:F', // Note: lowercase 'r' as specified
        valueInputOption: 'RAW',
        requestBody: { values },
      });
    } catch (error) {
      console.error('Error creating book request:', error);
      throw error;
    }
  }

  // Reservation operations
  async getReservations(date?: string, time?: string): Promise<Reservation[]> {
    await this.ensureInitialized();
    try {
      const response = await this.sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetIdReservations,
        range: 'Table Reservations!A:H',
      });

      const rows = response.data.values || [];
      if (rows.length === 0) return [];

      const headers = rows[0];
      const reservations: Reservation[] = [];

      const timestampIdx = headers.indexOf('Timestamp');
      const telegramIdIdx = headers.indexOf('Telegram ID');
      const nameIdx = headers.indexOf('Name');
      const phoneIdx = headers.indexOf('Phone');
      const dateIdx = headers.indexOf('Date');
      const timeIdx = headers.indexOf('Time');
      const peopleIdx = headers.indexOf('People');
      const statusIdx = headers.indexOf('Status');

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const rowDate = row[dateIdx];
        const rowTime = row[timeIdx];
        const rowStatus = row[statusIdx];

        if (rowStatus === 'Active') {
          if (!date || rowDate === date) {
            if (!time || rowTime === time) {
              reservations.push({
                timestamp: row[timestampIdx] || '',
                telegramId: row[telegramIdIdx] || '',
                name: row[nameIdx] || '',
                phone: row[phoneIdx] || '',
                date: rowDate || '',
                time: rowTime || '',
                people: parseInt(row[peopleIdx] || '0'),
                status: rowStatus as 'Active' | 'Cancelled',
              });
            }
          }
        }
      }

      return reservations;
    } catch (error) {
      console.error('Error getting reservations:', error);
      throw error;
    }
  }

  async createReservation(reservation: Omit<Reservation, 'timestamp'>): Promise<void> {
    await this.ensureInitialized();
    try {
      const timestamp = new Date().toISOString();
      const values = [[
        timestamp,
        reservation.telegramId,
        reservation.name,
        reservation.phone,
        reservation.date,
        reservation.time,
        reservation.people,
        reservation.status,
      ]];

      await this.sheets.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetIdReservations,
        range: 'Table Reservations!A:H',
        valueInputOption: 'RAW',
        requestBody: { values },
      });
    } catch (error) {
      console.error('Error creating reservation:', error);
      throw error;
    }
  }

  async getUserReservations(telegramIdOrUsername: string | number): Promise<Reservation[]> {
    await this.ensureInitialized();
    try {
      // Normalize search value (handle both ID and username)
      const searchValue = typeof telegramIdOrUsername === 'number' 
        ? `user_${telegramIdOrUsername}` 
        : telegramIdOrUsername.startsWith('@') 
          ? telegramIdOrUsername 
          : `@${telegramIdOrUsername}`;
      
      // Also check for user_ID format as fallback
      const fallbackValue = typeof telegramIdOrUsername === 'number' 
        ? String(telegramIdOrUsername) 
        : undefined;
      
      const response = await this.sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetIdReservations,
        range: 'Table Reservations!A:H',
      });

      const rows = response.data.values || [];
      if (rows.length === 0) return [];

      const headers = rows[0];
      const reservations: Reservation[] = [];

      const timestampIdx = headers.indexOf('Timestamp');
      const telegramIdIdx = headers.indexOf('Telegram ID');
      const nameIdx = headers.indexOf('Name');
      const phoneIdx = headers.indexOf('Phone');
      const dateIdx = headers.indexOf('Date');
      const timeIdx = headers.indexOf('Time');
      const peopleIdx = headers.indexOf('People');
      const statusIdx = headers.indexOf('Status');

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const rowTelegramId = (row[telegramIdIdx] || '').toString().trim();
        
        // Match by username (with @) or user_ID format, or exact match
        if ((rowTelegramId === searchValue || 
             (fallbackValue && rowTelegramId === fallbackValue) ||
             rowTelegramId === String(telegramIdOrUsername)) && 
            row[statusIdx] === 'Active') {
          reservations.push({
            timestamp: row[timestampIdx] || '',
            telegramId: row[telegramIdIdx] || '',
            name: row[nameIdx] || '',
            phone: row[phoneIdx] || '',
            date: row[dateIdx] || '',
            time: row[timeIdx] || '',
            people: parseInt(row[peopleIdx] || '0'),
            status: row[statusIdx] as 'Active' | 'Cancelled',
          });
        }
      }

      return reservations;
    } catch (error) {
      console.error('Error getting user reservations:', error);
      throw error;
    }
  }

  async cancelReservation(telegramIdOrUsername: string | number, date: string, time: string): Promise<void> {
    await this.ensureInitialized();
    try {
      const response = await this.sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetIdReservations,
        range: 'Table Reservations!A:H',
      });

      const rows = response.data.values || [];
      if (rows.length === 0) return;

      const headers = rows[0];
      const statusIdx = headers.indexOf('Status');
      
      // Normalize search value (handle both ID and username)
      const searchValue = typeof telegramIdOrUsername === 'number' 
        ? `user_${telegramIdOrUsername}` 
        : telegramIdOrUsername.startsWith('@') 
          ? telegramIdOrUsername 
          : `@${telegramIdOrUsername}`;
      
      // Also check for user_ID format as fallback
      const fallbackValue = typeof telegramIdOrUsername === 'number' 
        ? String(telegramIdOrUsername) 
        : undefined;
      
      const telegramIdIdx = headers.indexOf('Telegram ID');
      const dateIdx = headers.indexOf('Date');
      const timeIdx = headers.indexOf('Time');

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const rowTelegramId = (row[telegramIdIdx] || '').toString().trim();
        const rowDate = row[dateIdx];
        const rowTime = row[timeIdx];

        // Match by username (with @) or user_ID format, and date/time
        if ((rowTelegramId === searchValue || 
             (fallbackValue && rowTelegramId === fallbackValue) ||
             rowTelegramId === String(telegramIdOrUsername)) && 
            rowDate === date && rowTime === time) {
          const range = `Table Reservations!H${i + 1}`;
          await this.sheets.spreadsheets.values.update({
            spreadsheetId: this.spreadsheetIdReservations,
            range,
            valueInputOption: 'RAW',
            requestBody: { values: [['Cancelled']] },
          });
          break;
        }
      }
    } catch (error) {
      console.error('Error cancelling reservation:', error);
      throw error;
    }
  }

  // Get all events and reservations for reminder system
  async getAllEventsForReminders(): Promise<Event[]> {
    const events = await this.getEvents();
    return events.filter(e => e.status === 'open');
  }

  async getAllReservationsForReminders(): Promise<Reservation[]> {
    return this.getReservations();
  }

  // Book reservation operations
  async createBookReservation(reservation: Omit<BookReservation, 'id' | 'timestamp'>): Promise<void> {
    await this.ensureInitialized();
    try {
      // Get existing reservations to determine next ID
      // Reservations sheet is in events/reservations file, not books file
      let existingReservations: BookReservation[] = [];
      try {
        existingReservations = await this.getUserBookReservations('');
      } catch (error) {
        console.log('Could not fetch existing reservations for ID generation, using empty array');
      }
      
      let maxId = 0;
      for (const res of existingReservations) {
        // Try to parse ID as number or use 0
        const id = parseInt(res.id) || 0;
        if (id > maxId) maxId = id;
      }

      // Column order: id, book_name, tg_id, name, last_name, phone, Комментарий
      // Use firstName and lastName from reservation, or split name if not provided
      const firstName = (reservation as any).firstName || reservation.name.trim().split(/\s+/)[0] || '';
      const lastName = (reservation as any).lastName || reservation.name.trim().split(/\s+/).slice(1).join(' ') || '';
      
      // Generate unique ID (using timestamp-based ID like in the example data)
      const uniqueId = Date.now().toString(36) + Math.random().toString(36).substring(2, 15);
      
      const values = [[
        uniqueId, // id (use unique ID format like in example)
        reservation.bookTitle, // book_name
        reservation.telegramId, // tg_id (should be username or ID)
        firstName, // name
        lastName, // last_name
        reservation.phone, // phone
        `Автор: ${reservation.bookAuthor}${reservation.bookPublisher ? `, Издательство: ${reservation.bookPublisher}` : ''}, Количество: ${reservation.quantity}`, // Комментарий
      ]];

      // Reservations sheet is in events/reservations file, not books file
      // Try events file first, then books file as fallback
      try {
        await this.sheets.spreadsheets.values.append({
          spreadsheetId: this.spreadsheetIdEvents,
          range: 'Reservations!A:G', // Note: Sheet is called "Reservations" for book reservations
          valueInputOption: 'RAW',
          requestBody: { values },
        });
      } catch (error: any) {
        // If not found in events file, try books file as fallback
        if (error.message && error.message.includes('Unable to parse range')) {
          console.log('Reservations sheet not found in events file, trying books file...');
      await this.sheets.spreadsheets.values.append({
            spreadsheetId: this.spreadsheetIdBooks,
            range: 'Reservations!A:G',
        valueInputOption: 'RAW',
        requestBody: { values },
      });
        } else {
          throw error;
        }
      }
    } catch (error) {
      console.error('Error creating book reservation:', error);
      throw error;
    }
  }

  async getUserBookReservations(telegramIdOrUsername: string | number): Promise<BookReservation[]> {
    await this.ensureInitialized();
    try {
      // Normalize search value (handle both ID and username)
      const searchValue = typeof telegramIdOrUsername === 'number' 
        ? `user_${telegramIdOrUsername}` 
        : telegramIdOrUsername.startsWith('@') 
          ? telegramIdOrUsername 
          : `@${telegramIdOrUsername}`;
      
      // Also check for user_ID format as fallback
      const fallbackValue = typeof telegramIdOrUsername === 'number' 
        ? String(telegramIdOrUsername) 
        : undefined;
      
      // Try to get the sheet - Reservations is in the events/reservations file, not books file
      // First try events file, then try books file as fallback
      let response;
      let range = 'Reservations!A:G';
      
      console.log(`Attempting to get Reservations sheet from events file: ${this.spreadsheetIdEvents}`);
      try {
        response = await this.sheets.spreadsheets.values.get({
          spreadsheetId: this.spreadsheetIdEvents,
          range: range,
        });
        console.log('Successfully found Reservations sheet in events file');
      } catch (error: any) {
        console.error('Error getting Reservations from events file:', error.message);
        // If not found in events file, try books file as fallback
        if (error.message && (error.message.includes('Unable to parse range') || error.message.includes('Unable to parse'))) {
          console.log('Reservations sheet not found in events file, trying books file...');
          try {
            response = await this.sheets.spreadsheets.values.get({
              spreadsheetId: this.spreadsheetIdBooks,
              range: range,
            });
            console.log('Successfully found Reservations sheet in books file');
          } catch (booksError: any) {
            console.error('Error getting Reservations from books file:', booksError.message);
            // Try to list available sheets to help debug
            try {
              const sheetsInfo = await this.sheets.spreadsheets.get({
                spreadsheetId: this.spreadsheetIdEvents,
              });
              const sheetNames = sheetsInfo.data.sheets?.map((s: any) => s.properties?.title).filter(Boolean) || [];
              console.log(`Available sheets in events file (${this.spreadsheetIdEvents}): ${sheetNames.join(', ')}`);
            } catch (e) {
              console.error('Could not list sheets:', e);
            }
            throw booksError;
          }
        } else {
          throw error;
        }
      }

      const rows = response.data.values || [];
      if (rows.length === 0) return [];

      const headers = rows[0];
      const reservations: BookReservation[] = [];

      const idIdx = headers.indexOf('id');
      const bookNameIdx = headers.indexOf('book_name');
      const telegramIdIdx = headers.indexOf('tg_id');
      const nameIdx = headers.indexOf('name');
      const lastNameIdx = headers.indexOf('last_name');
      const phoneIdx = headers.indexOf('phone');
      const commentIdx = headers.indexOf('Комментарий');

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.length === 0) continue; // Skip empty rows
        
        const rowTelegramId = (row[telegramIdIdx] || '').toString().trim();
        
        // Skip rows with empty tg_id if we're searching for a specific user
        if (telegramIdOrUsername && !rowTelegramId) {
          continue;
        }
        
        // Match by username (with @) or user_ID format, or exact match
        if (!telegramIdOrUsername || 
            rowTelegramId === searchValue || 
            (fallbackValue && rowTelegramId === fallbackValue) ||
            rowTelegramId === String(telegramIdOrUsername)) {
          const firstName = (row[nameIdx] || '').toString().trim();
          const lastName = (row[lastNameIdx] || '').toString().trim();
          const fullName = `${firstName} ${lastName}`.trim() || firstName || lastName;
          
          // Parse comment to extract author, publisher, quantity
          const comment = (row[commentIdx] || '').toString();
          let bookAuthor = '';
          let bookPublisher = '';
          let quantity = 1;
          
          // Try to parse comment: "Автор: X, Издательство: Y, Количество: Z"
          const authorMatch = comment.match(/Автор:\s*([^,]+)/);
          if (authorMatch) bookAuthor = authorMatch[1].trim();
          
          const publisherMatch = comment.match(/Издательство:\s*([^,]+)/);
          if (publisherMatch) bookPublisher = publisherMatch[1].trim();
          
          const quantityMatch = comment.match(/Количество:\s*(\d+)/);
          if (quantityMatch) quantity = parseInt(quantityMatch[1]) || 1;
          
          reservations.push({
            id: (row[idIdx] || '').toString().trim(),
            timestamp: new Date().toISOString(), // No timestamp column
            telegramId: rowTelegramId,
            name: fullName,
            phone: (row[phoneIdx] || '').toString().trim(),
            bookTitle: (row[bookNameIdx] || '').toString().trim(),
            bookAuthor: bookAuthor,
            bookPublisher: bookPublisher || undefined,
            quantity: quantity,
            status: 'Active', // No status column, assume active
          });
        }
      }

      return reservations;
    } catch (error) {
      console.error('Error getting user book reservations:', error);
      throw error;
    }
  }

  async cancelBookReservation(telegramIdOrUsername: string | number, reservationId: string): Promise<void> {
    await this.ensureInitialized();
    try {
      // Normalize search value
      const searchValue = typeof telegramIdOrUsername === 'number' 
        ? `user_${telegramIdOrUsername}` 
        : telegramIdOrUsername.startsWith('@') 
          ? telegramIdOrUsername 
          : `@${telegramIdOrUsername}`;
      
      const fallbackValue = typeof telegramIdOrUsername === 'number' 
        ? String(telegramIdOrUsername) 
        : undefined;
      
      // Try to get the sheet - Reservations is in the events/reservations file
      // First try events file, then try books file as fallback
      let response;
      let targetSpreadsheetId = this.spreadsheetIdEvents; // Default to events file
      let range = 'Reservations!A:G';
      
      try {
        response = await this.sheets.spreadsheets.values.get({
          spreadsheetId: this.spreadsheetIdEvents,
          range: range,
        });
      } catch (error: any) {
        // If not found in events file, try books file as fallback
        if (error.message && error.message.includes('Unable to parse range')) {
          console.log('Reservations sheet not found in events file, trying books file...');
          targetSpreadsheetId = this.spreadsheetIdBooks;
          response = await this.sheets.spreadsheets.values.get({
            spreadsheetId: this.spreadsheetIdBooks,
            range: range,
          });
        } else {
          throw error;
        }
      }

      const rows = response.data.values || [];
      if (rows.length === 0) return;

      const headers = rows[0];
      const idIdx = headers.indexOf('id');
      const telegramIdIdx = headers.indexOf('tg_id');

      // Since there's no status column, we'll delete the row by clearing it
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const rowId = (row[idIdx] || '').toString().trim();
        const rowTelegramId = (row[telegramIdIdx] || '').toString().trim();

        // Match by reservation ID and username/ID
        if (rowId === reservationId && 
            (rowTelegramId === searchValue || 
             (fallbackValue && rowTelegramId === fallbackValue) ||
             rowTelegramId === String(telegramIdOrUsername))) {
          // Clear the entire row using the same spreadsheet we read from
          const updateRange = `Reservations!A${i + 1}:G${i + 1}`;
          await this.sheets.spreadsheets.values.update({
            spreadsheetId: targetSpreadsheetId,
            range: updateRange,
            valueInputOption: 'RAW',
            requestBody: { values: [['', '', '', '', '', '', '']] },
          });
          break;
        }
      }
    } catch (error) {
      console.error('Error cancelling book reservation:', error);
      throw error;
    }
  }
}


