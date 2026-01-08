import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse/sync';
import * as lockfile from 'proper-lockfile';
import { Event, EventRegistration, Book, BookRequest, Reservation, BookReservation } from '../types';

// Get paths relative to project root (works both in src/ and dist/)
const projectRoot = path.resolve(__dirname, '../..');
const BOOKS_CSV_PATH = path.join(projectRoot, 'Матрица ассортимента - Общая матрица товаров.csv');
const REGISTRATIONS_CSV_PATH = path.join(projectRoot, 'Искатели бот - Запись на мероприятия.csv');
const EVENTS_CSV_PATH = path.join(projectRoot, 'События.csv');
const BOOK_RESERVATIONS_CSV_PATH = path.join(projectRoot, 'Бронирования книг.csv');

export class CSVService {
  private booksCache: Book[] | null = null;
  private registrationsCache: EventRegistration[] | null = null;
  private eventsCache: Event[] | null = null;
  private lastBooksRead: number = 0;
  private lastRegistrationsRead: number = 0;
  private lastEventsRead: number = 0;
  private readonly CACHE_TTL = 60000; // 1 minute cache for books
  private readonly EVENTS_CACHE_TTL = 5000; // 5 seconds cache for events (for live updates)
  private readonly MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB max file size

  // Helper to read and parse CSV file
  private readCSV(filePath: string): any[] {
    try {
      // Check if file exists
      if (!fs.existsSync(filePath)) {
        console.warn(`CSV file does not exist: ${filePath}`);
        return [];
      }

      // Check file size
      const stats = fs.statSync(filePath);
      if (stats.size > this.MAX_FILE_SIZE) {
        throw new Error(`File too large: ${stats.size} bytes (max: ${this.MAX_FILE_SIZE} bytes)`);
      }

      const fileContent = fs.readFileSync(filePath, 'utf-8');
      
      // Try parsing with better error handling
      try {
        const records = parse(fileContent, {
          columns: true,
          skip_empty_lines: true,
          relax_column_count: true,
          bom: true,
          quote: '"',
          escape: '"',
          relax_quotes: true,
          skip_records_with_error: true, // Skip problematic rows instead of failing
          on_record: (record: any, context: any) => {
            // Additional validation - filter out completely empty records
            const hasData = Object.values(record).some((val: any) => val && String(val).trim());
            return hasData ? record : null;
          },
        });
        return records.filter(r => r !== null);
      } catch (parseError: any) {
        // If parsing fails, try to recover by parsing line by line
        console.warn(`Error parsing CSV file ${filePath}, attempting line-by-line recovery:`, parseError.message);
        return this.readCSVLineByLine(filePath);
      }
    } catch (error) {
      console.error(`Error reading CSV file ${filePath}:`, error);
      return [];
    }
  }

  // Fallback method for problematic CSV files
  private readCSVLineByLine(filePath: string): any[] {
    try {
      const fileContent = fs.readFileSync(filePath, 'utf-8');
      const lines = fileContent.split('\n').filter(line => line.trim());
      
      if (lines.length < 2) return [];
      
      // Parse header
      const headerLine = lines[0];
      let headers: string[] = [];
      try {
        const headerRecords = parse(headerLine, {
          columns: false,
          skip_empty_lines: false,
          relax_column_count: true,
          quote: '"',
          escape: '"',
          relax_quotes: true,
        });
        headers = headerRecords[0] || [];
      } catch (error) {
        console.error('Error parsing CSV header:', error);
        return [];
      }
      
      // Parse rows
      const records: any[] = [];
      for (let i = 1; i < lines.length; i++) {
        try {
          const rowRecords = parse(lines[i], {
            columns: false,
            skip_empty_lines: false,
            relax_column_count: true,
            quote: '"',
            escape: '"',
            relax_quotes: true,
          });
          
          if (rowRecords[0] && rowRecords[0].length > 0) {
            const record: any = {};
            headers.forEach((header, idx) => {
              record[header] = rowRecords[0][idx] || '';
            });
            // Only add if record has some data
            if (Object.values(record).some(val => val && String(val).trim())) {
              records.push(record);
            }
          }
        } catch (rowError) {
          // Skip problematic rows
          console.warn(`Skipping problematic row ${i + 1}:`, rowError);
          continue;
        }
      }
      
      return records;
    } catch (error) {
      console.error(`Error in line-by-line CSV reading:`, error);
      return [];
    }
  }

  // Helper to write CSV file with file locking
  private async writeCSV(filePath: string, headers: string[], rows: any[][]): Promise<void> {
    let release: (() => Promise<void>) | null = null;
    try {
      // Acquire lock
      release = await lockfile.lock(filePath, {
        retries: {
          retries: 10,
          minTimeout: 100,
          maxTimeout: 1000,
        },
      });

      const csvContent = [
        headers.join(','),
        ...rows.map(row => row.map(cell => {
          // Escape commas and quotes in cell values
          const cellStr = String(cell || '');
          if (cellStr.includes(',') || cellStr.includes('"') || cellStr.includes('\n')) {
            return `"${cellStr.replace(/"/g, '""')}"`;
          }
          return cellStr;
        }).join(','))
      ].join('\n');
      
      fs.writeFileSync(filePath, csvContent, 'utf-8');
    } catch (error) {
      console.error(`Error writing CSV file ${filePath}:`, error);
      throw error;
    } finally {
      // Release lock
      if (release) {
        try {
          await release();
        } catch (releaseError) {
          console.error(`Error releasing lock for ${filePath}:`, releaseError);
        }
      }
    }
  }

  // Inventory operations
  async searchBooks(query: string): Promise<Book[]> {
    try {
      const now = Date.now();
      if (!this.booksCache || (now - this.lastBooksRead) > this.CACHE_TTL) {
        // Read raw file content
        const fileContent = fs.readFileSync(BOOKS_CSV_PATH, 'utf-8');
        
        // Parse entire CSV file at once to handle multi-line fields correctly
        const allRecords = parse(fileContent, {
          columns: false,
          skip_empty_lines: false,
          relax_column_count: true,
          quote: '"',
          escape: '"',
          relax_quotes: true,
          skip_records_with_error: true,
          bom: true, // Handle BOM if present
        });
        
        if (allRecords.length < 2) return [];
        
        // First record is date row, second is header row
        const headers = allRecords[1] || [];
        console.log(`CSV Headers (first 10):`, headers.slice(0, 10).map((h: string, i: number) => `${i}: "${h}"`).join(', '));
        
        const titleIdx = headers.findIndex((h: string) => h && (h.trim().includes('Название') || h.trim().includes('Title')));
        const authorIdx = headers.findIndex((h: string) => h && (h.trim().includes('Автор') || h.trim().includes('Author')));
        const availabilityIdx = headers.findIndex((h: string) => h && (h.trim().includes('Наличие') || h.trim().includes('Availability')));
        const categoryIdx = headers.findIndex((h: string) => h && (h.trim().includes('Жанр') || h.trim().includes('Category')));
        const priceIdx = headers.findIndex((h: string) => h && (h.trim().includes('Цена') || h.trim().includes('Price')));
        const publisherIdx = headers.findIndex((h: string) => h && (h.trim().includes('Поставщик') || h.trim().includes('Publisher')));
        
        console.log(`Column indices - Title: ${titleIdx}, Author: ${authorIdx}, Availability: ${availabilityIdx}`);
        
        if (titleIdx === -1 || authorIdx === -1) {
          console.error('Could not find required columns in books CSV');
          console.error('All headers:', headers.map((h: string, i: number) => `${i}: "${h}"`).join(', '));
          return [];
        }
        
        if (availabilityIdx === -1) {
          console.warn('Could not find "Наличие" column, defaulting to 0 availability');
        }
        
        // Parse all data rows (starting from index 2, skipping date row and header row)
        const books: Book[] = [];
        for (let i = 2; i < allRecords.length; i++) {
          try {
            const row = allRecords[i];
            if (!row || row.length === 0) continue;
            
            const title = (row[titleIdx] || '').trim();
            const author = (row[authorIdx] || '').trim();
            
            // Debug: log first few rows with authors
            if (i === 2 && author) {
              console.log(`Sample row ${i}: title="${title}", author="${author}"`);
            }
            
            // Debug: log rows around where Нестерюк should be (rows 33-45 in CSV = indices 33-45 in records array)
            if (i >= 33 && i <= 45 && author) {
              console.log(`Row ${i} (CSV record ${i+1}): title="${title.substring(0, 40)}...", author="${author}"`);
            }
            
            if (!title && !author) continue;
            
            // Parse availability - handle various formats
            let availability = 0;
            if (availabilityIdx >= 0 && row[availabilityIdx] !== undefined) {
              const availabilityStr = (row[availabilityIdx] || '').toString().trim();
              // Remove all non-digit characters except minus sign at the start
              const cleaned = availabilityStr.replace(/[^\d]/g, '');
              availability = parseInt(cleaned) || 0;
              // Ensure non-negative
              if (availability < 0) availability = 0;
            }
            const category = categoryIdx >= 0 ? (row[categoryIdx] || '').trim() : '';
            const priceStr = priceIdx >= 0 ? (row[priceIdx] || '').toString().trim().replace(/[^\d.]/g, '') : '';
            const price = priceStr ? parseFloat(priceStr) : undefined;
            const publisher = publisherIdx >= 0 ? (row[publisherIdx] || '').trim() : '';
            
            books.push({
              title,
              author,
              availability,
              category: category || undefined,
              price,
              publisher: publisher || undefined,
              imageUrl: undefined,
            });
          } catch (rowError) {
            // Skip problematic rows
            console.warn(`Error parsing row ${i + 1}:`, rowError);
            continue;
          }
        }
        
        this.booksCache = books;
        this.lastBooksRead = now;
        console.log(`Loaded ${books.length} books into cache`);
        // Log sample authors for debugging
        const sampleAuthors = [...new Set(books.slice(0, 20).map(b => b.author).filter(a => a))];
        console.log(`Sample authors in cache:`, sampleAuthors);
      }
      
      // Filter by query from cache
      const queryLower = query.toLowerCase().trim();
      console.log(`Searching for query: "${query}" (normalized: "${queryLower}")`);
      console.log(`Total books in cache: ${this.booksCache.length}`);
      
      // Check if author exists in cache (for debugging)
      const authorsWithNesteryuk = this.booksCache
        .filter(b => b.author && b.author.toLowerCase().includes('нестерюк'))
        .map(b => b.author);
      if (authorsWithNesteryuk.length > 0) {
        console.log(`Found ${authorsWithNesteryuk.length} books with "нестерюк" in author:`, [...new Set(authorsWithNesteryuk)].slice(0, 10));
      }
      
      const results = this.booksCache.filter(book => {
        const titleLower = book.title.toLowerCase();
        const authorLower = book.author.toLowerCase();
        const publisherLower = (book.publisher || '').toLowerCase();
        
        // Primary search: simple contains match (exact substring)
        const simpleMatch = titleLower.includes(queryLower) || 
                           authorLower.includes(queryLower) || 
                           publisherLower.includes(queryLower);
        
        if (simpleMatch) {
          return true;
        }
        
        // Flexible matching: normalize punctuation for queries with dots/commas
        // This handles cases like "Нестерюк Д.Д." matching "Нестерюк Д.Д." or "Нестерюк Д Д"
        if (/[.,;:!?]/.test(query)) {
          const normalizeForFlexible = (str: string): string => {
            return str
              .toLowerCase()
              .trim()
              .replace(/[.,;:!?]/g, ' ') // Replace punctuation with spaces
              .replace(/\s+/g, ' '); // Normalize multiple spaces
          };
          
          const queryFlexible = normalizeForFlexible(query);
          const titleFlexible = normalizeForFlexible(book.title);
          const authorFlexible = normalizeForFlexible(book.author);
          const publisherFlexible = normalizeForFlexible(book.publisher || '');
          
          const flexibleMatch = titleFlexible.includes(queryFlexible) ||
                               authorFlexible.includes(queryFlexible) ||
                               publisherFlexible.includes(queryFlexible);
          
          if (flexibleMatch) {
            return true;
          }
        }
        
        return false;
      });
      
      console.log(`Found ${results.length} matching books`);
      return results;
    } catch (error) {
      console.error('Error searching books:', error);
      throw error;
    }
  }

  // Event operations - read from events CSV
  async getEvents(forceRefresh: boolean = false): Promise<Event[]> {
    try {
      const now = Date.now();
      if (forceRefresh || !this.eventsCache || (now - this.lastEventsRead) > this.EVENTS_CACHE_TTL) {
        // Check if events CSV exists, create if not
        if (!fs.existsSync(EVENTS_CSV_PATH)) {
          // Create empty events CSV with headers
          const headers = ['event_id', 'name', 'description', 'date', 'time', 'capacity', 'poster_url', 'status'];
          await this.writeCSV(EVENTS_CSV_PATH, headers, []);
          this.eventsCache = [];
          this.lastEventsRead = now;
          return [];
        }

        const records = this.readCSV(EVENTS_CSV_PATH);
        const events: Event[] = [];
        
        for (const row of records) {
          const eventId = (row['event_id'] || '').trim();
          const status = (row['status'] || 'open').toLowerCase().trim();
          
          // Skip header row or empty rows
          if (!eventId || eventId === 'event_id' || status === 'closed') continue;
          
          const name = (row['name'] || '').trim();
          const description = (row['description'] || '').trim();
          const date = (row['date'] || '').trim();
          const time = (row['time'] || '').trim();
          const capacityStr = (row['capacity'] || '').trim();
          const capacity = capacityStr ? parseInt(capacityStr) : undefined;
          let posterUrl = (row['poster_url'] || '').trim();
          // Clean URL: remove brackets and other invalid characters
          if (posterUrl) {
            posterUrl = posterUrl.replace(/[\[\]]/g, "").trim();
          }
          
          events.push({
            eventId,
            name: name || eventId,
            description: description || `Мероприятие: ${name || eventId}`,
            date,
            time,
            capacity,
            posterUrl: posterUrl || undefined,
            status: status === 'closed' ? 'closed' : 'open',
          });
        }
        
        this.eventsCache = events;
        this.lastEventsRead = now;
      }
      
      return this.eventsCache;
    } catch (error) {
      console.error('Error getting events:', error);
      throw error;
    }
  }

  async createEvent(event: Omit<Event, 'status'> & { status?: 'open' | 'closed' }): Promise<void> {
    try {
      // Check if events CSV exists, create if not
      if (!fs.existsSync(EVENTS_CSV_PATH)) {
        const headers = ['event_id', 'name', 'description', 'date', 'time', 'capacity', 'poster_url', 'status'];
        this.writeCSV(EVENTS_CSV_PATH, headers, []);
      }

      const records = this.readCSV(EVENTS_CSV_PATH);
      
      // Check if event with same ID already exists
      if (records.some(row => (row['event_id'] || '').trim() === event.eventId)) {
        throw new Error(`Event with ID "${event.eventId}" already exists`);
      }
      
      // Add new event
      const newRow = {
        event_id: event.eventId,
        name: event.name,
        description: event.description || '',
        date: event.date || '',
        time: event.time || '',
        capacity: event.capacity ? String(event.capacity) : '',
        poster_url: event.posterUrl || '',
        status: event.status || 'open',
      };
      
      records.push(newRow);
      
      // Write back to CSV
      const headers = ['event_id', 'name', 'description', 'date', 'time', 'capacity', 'poster_url', 'status'];
      const rows = records.map(row => [
        row['event_id'] || '',
        row['name'] || '',
        row['description'] || '',
        row['date'] || '',
        row['time'] || '',
        row['capacity'] || '',
        row['poster_url'] || '',
        row['status'] || 'open',
      ]);
      
      await this.writeCSV(EVENTS_CSV_PATH, headers, rows);
      
      // Force refresh cache immediately
      this.eventsCache = null;
      this.lastEventsRead = 0;
      // Pre-load the new event into cache
      await this.getEvents(true);
    } catch (error) {
      console.error('Error creating event:', error);
      throw error;
    }
  }

  async updateEvent(eventId: string, updates: Partial<Event>): Promise<void> {
    try {
      if (!fs.existsSync(EVENTS_CSV_PATH)) {
        throw new Error('Events CSV file does not exist');
      }

      const records = this.readCSV(EVENTS_CSV_PATH);
      
      // Find and update event
      let found = false;
      for (const row of records) {
        if ((row['event_id'] || '').trim() === eventId) {
          if (updates.name !== undefined) row['name'] = updates.name;
          if (updates.description !== undefined) row['description'] = updates.description;
          if (updates.date !== undefined) row['date'] = updates.date;
          if (updates.time !== undefined) row['time'] = updates.time;
          if (updates.capacity !== undefined) row['capacity'] = updates.capacity ? String(updates.capacity) : '';
          if (updates.posterUrl !== undefined) row['poster_url'] = updates.posterUrl || '';
          if (updates.status !== undefined) row['status'] = updates.status;
          found = true;
          break;
        }
      }
      
      if (!found) {
        throw new Error(`Event with ID "${eventId}" not found`);
      }
      
      // Write back to CSV
      const headers = ['event_id', 'name', 'description', 'date', 'time', 'capacity', 'poster_url', 'status'];
      const rows = records.map(row => [
        row['event_id'] || '',
        row['name'] || '',
        row['description'] || '',
        row['date'] || '',
        row['time'] || '',
        row['capacity'] || '',
        row['poster_url'] || '',
        row['status'] || 'open',
      ]);
      
      await this.writeCSV(EVENTS_CSV_PATH, headers, rows);
      
      // Force refresh cache immediately
      this.eventsCache = null;
      this.lastEventsRead = 0;
      await this.getEvents(true);
    } catch (error) {
      console.error('Error updating event:', error);
      throw error;
    }
  }

  async deleteEvent(eventId: string): Promise<void> {
    try {
      if (!fs.existsSync(EVENTS_CSV_PATH)) {
        throw new Error('Events CSV file does not exist');
      }

      const records = this.readCSV(EVENTS_CSV_PATH);
      
      // Filter out the event to delete
      const filteredRecords = records.filter(row => {
        const rowEventId = (row['event_id'] || '').trim();
        // Keep header row
        if (rowEventId === 'event_id') return true;
        return rowEventId !== eventId;
      });
      
      // Write back to CSV
      const headers = ['event_id', 'name', 'description', 'date', 'time', 'capacity', 'poster_url', 'status'];
      const rows = filteredRecords.map(row => [
        row['event_id'] || '',
        row['name'] || '',
        row['description'] || '',
        row['date'] || '',
        row['time'] || '',
        row['capacity'] || '',
        row['poster_url'] || '',
        row['status'] || 'open',
      ]);
      
      await this.writeCSV(EVENTS_CSV_PATH, headers, rows);
      
      // Force refresh cache immediately
      this.eventsCache = null;
      this.lastEventsRead = 0;
      await this.getEvents(true);
    } catch (error) {
      console.error('Error deleting event:', error);
      throw error;
    }
  }

  async getEventById(eventId: string): Promise<Event | null> {
    const events = await this.getEvents();
    return events.find(e => e.eventId === eventId) || null;
  }

  async getEventRegistrations(eventId: string): Promise<EventRegistration[]> {
    try {
      const now = Date.now();
      if (!this.registrationsCache || (now - this.lastRegistrationsRead) > this.CACHE_TTL) {
        const records = this.readCSV(REGISTRATIONS_CSV_PATH);
        
        const registrations: EventRegistration[] = [];
        
        for (const row of records) {
          const eventName = (row['event_name'] || row['eventName'] || '').trim();
          const tgId = (row['tg_id'] || row['tgId'] || '').trim();
          const name = (row['name'] || '').trim();
          const lastName = (row['last_name'] || row['lastName'] || '').trim();
          const fullName = lastName ? `${name} ${lastName}`.trim() : name;
          const phone = (row['phone'] || '').trim();
          const id = (row['id'] || '').trim();
          
          if (!eventName || !tgId) continue;
          
          registrations.push({
            timestamp: new Date().toISOString(), // CSV doesn't have timestamp, use current time
            telegramId: tgId,
            name: fullName || name,
            phone: phone || '',
            eventId: eventName,
            status: 'Registered' as const,
          });
        }
        
        this.registrationsCache = registrations;
        this.lastRegistrationsRead = now;
      }
      
      if (!eventId) {
        return this.registrationsCache;
      }
      
      return this.registrationsCache.filter(r => r.eventId === eventId && r.status === 'Registered');
    } catch (error) {
      console.error('Error getting event registrations:', error);
      throw error;
    }
  }

  async registerForEvent(registration: Omit<EventRegistration, 'timestamp'>): Promise<void> {
    try {
      // Read existing registrations
      const records = this.readCSV(REGISTRATIONS_CSV_PATH);
      
      // Get next ID
      let maxId = 0;
      for (const row of records) {
        const idStr = (row['id'] || '').trim();
        // Skip header row
        if (idStr === 'id') continue;
        const id = parseInt(idStr) || 0;
        if (id > maxId) maxId = id;
      }
      
      // Split name into first and last name
      const nameParts = registration.name.trim().split(/\s+/);
      const firstName = nameParts[0] || registration.name;
      const lastName = nameParts.slice(1).join(' ') || '';
      
      // Add new registration
      const newRow = {
        id: String(maxId + 1),
        name: firstName,
        last_name: lastName,
        phone: registration.phone,
        tg_id: registration.telegramId,
        event_name: registration.eventId,
      };
      
      records.push(newRow);
      
      // Write back to CSV
      const headers = ['id', 'name', 'last_name', 'phone', 'tg_id', 'event_name'];
      const rows = records.map(row => [
        row['id'] || '',
        row['name'] || '',
        row['last_name'] || '',
        row['phone'] || '',
        row['tg_id'] || '',
        row['event_name'] || '',
      ]);
      
      await this.writeCSV(REGISTRATIONS_CSV_PATH, headers, rows);
      
      // Invalidate cache
      this.registrationsCache = null;
      this.lastRegistrationsRead = 0;
    } catch (error) {
      console.error('Error registering for event:', error);
      throw error;
    }
  }

  async getUserEventRegistrations(telegramId: string): Promise<EventRegistration[]> {
    const allRegistrations = await this.getEventRegistrations('');
    return allRegistrations.filter(r => r.telegramId === telegramId && r.status === 'Registered');
  }

  async cancelEventRegistration(telegramId: string, eventId: string): Promise<void> {
    try {
      // Read existing registrations
      const records = this.readCSV(REGISTRATIONS_CSV_PATH);
      
      // Find and remove matching registration
      const filteredRecords = records.filter(row => {
        const rowTgId = (row['tg_id'] || '').trim();
        const rowEventName = (row['event_name'] || '').trim();
        // Keep header row
        if (rowTgId === 'tg_id' || rowEventName === 'event_name') return true;
        return !(rowTgId === telegramId && rowEventName === eventId);
      });
      
      // Write back to CSV
      const headers = ['id', 'name', 'last_name', 'phone', 'tg_id', 'event_name'];
      const rows = filteredRecords.map(row => [
        row['id'] || '',
        row['name'] || '',
        row['last_name'] || '',
        row['phone'] || '',
        row['tg_id'] || '',
        row['event_name'] || '',
      ]);
      
      await       await this.writeCSV(REGISTRATIONS_CSV_PATH, headers, rows);
      
      // Invalidate cache
      this.registrationsCache = null;
      this.lastRegistrationsRead = 0;
    } catch (error) {
      console.error('Error cancelling registration:', error);
      throw error;
    }
  }

  // Book request operations - not implemented in CSV yet
  async createBookRequest(request: Omit<BookRequest, 'timestamp'>): Promise<void> {
    // TODO: Implement book requests CSV if needed
    console.log('Book request created (not saved to CSV):', request);
  }

  // Book reservation operations
  async createBookReservation(reservation: Omit<BookReservation, 'id' | 'timestamp'>): Promise<void> {
    try {
      // Check if book reservations CSV exists, create if not
      if (!fs.existsSync(BOOK_RESERVATIONS_CSV_PATH)) {
        const headers = ['id', 'telegram_id', 'name', 'phone', 'book_title', 'book_author', 'book_publisher', 'quantity', 'status', 'created_at'];
        await this.writeCSV(BOOK_RESERVATIONS_CSV_PATH, headers, []);
      }

      const records = this.readCSV(BOOK_RESERVATIONS_CSV_PATH);
      
      // Get next ID
      let maxId = 0;
      for (const row of records) {
        const idStr = (row['id'] || '').trim();
        if (idStr === 'id') continue;
        const id = parseInt(idStr) || 0;
        if (id > maxId) maxId = id;
      }
      
      const timestamp = new Date().toISOString();
      const newRow = {
        id: String(maxId + 1),
        telegram_id: reservation.telegramId,
        name: reservation.name,
        phone: reservation.phone,
        book_title: reservation.bookTitle,
        book_author: reservation.bookAuthor,
        book_publisher: reservation.bookPublisher || '',
        quantity: String(reservation.quantity),
        status: reservation.status || 'Active',
        created_at: timestamp,
      };
      
      records.push(newRow);
      
      // Write back to CSV
      const headers = ['id', 'telegram_id', 'name', 'phone', 'book_title', 'book_author', 'book_publisher', 'quantity', 'status', 'created_at'];
      const rows = records.map(row => [
        row['id'] || '',
        row['telegram_id'] || '',
        row['name'] || '',
        row['phone'] || '',
        row['book_title'] || '',
        row['book_author'] || '',
        row['book_publisher'] || '',
        row['quantity'] || '',
        row['status'] || 'Active',
        row['created_at'] || '',
      ]);
      
      await this.writeCSV(BOOK_RESERVATIONS_CSV_PATH, headers, rows);
      
      // Note: Book reservations don't have cache, but if added in future, invalidate here
    } catch (error) {
      console.error('Error creating book reservation:', error);
      throw error;
    }
  }

  async getUserBookReservations(telegramId: string): Promise<BookReservation[]> {
    try {
      if (!fs.existsSync(BOOK_RESERVATIONS_CSV_PATH)) {
        return [];
      }

      const records = this.readCSV(BOOK_RESERVATIONS_CSV_PATH);
      const reservations: BookReservation[] = [];
      
      for (const row of records) {
        const rowTgId = (row['telegram_id'] || '').trim();
        const status = (row['status'] || 'Active').trim();
        
        // Skip header row or empty rows
        if (rowTgId === 'telegram_id' || !rowTgId) continue;
        
        if (rowTgId === telegramId && status === 'Active') {
          reservations.push({
            id: (row['id'] || '').trim(),
            timestamp: (row['created_at'] || '').trim(),
            telegramId: rowTgId,
            name: (row['name'] || '').trim(),
            phone: (row['phone'] || '').trim(),
            bookTitle: (row['book_title'] || '').trim(),
            bookAuthor: (row['book_author'] || '').trim(),
            bookPublisher: (row['book_publisher'] || '').trim() || undefined,
            quantity: parseInt((row['quantity'] || '1').trim()) || 1,
            status: status as 'Active' | 'Completed' | 'Cancelled',
          });
        }
      }
      
      return reservations;
    } catch (error) {
      console.error('Error getting user book reservations:', error);
      throw error;
    }
  }

  async cancelBookReservation(reservationId: string, telegramId: string): Promise<void> {
    try {
      if (!fs.existsSync(BOOK_RESERVATIONS_CSV_PATH)) {
        throw new Error('Book reservations CSV file does not exist');
      }

      const records = this.readCSV(BOOK_RESERVATIONS_CSV_PATH);
      
      // Find and update reservation status
      let found = false;
      for (const row of records) {
        const rowId = (row['id'] || '').trim();
        const rowTgId = (row['telegram_id'] || '').trim();
        
        if (rowId === reservationId && rowTgId === telegramId) {
          row['status'] = 'Cancelled';
          found = true;
          break;
        }
      }
      
      if (!found) {
        throw new Error(`Book reservation with ID "${reservationId}" not found`);
      }
      
      // Write back to CSV
      const headers = ['id', 'telegram_id', 'name', 'phone', 'book_title', 'book_author', 'book_publisher', 'quantity', 'status', 'created_at'];
      const rows = records.map(row => [
        row['id'] || '',
        row['telegram_id'] || '',
        row['name'] || '',
        row['phone'] || '',
        row['book_title'] || '',
        row['book_author'] || '',
        row['book_publisher'] || '',
        row['quantity'] || '',
        row['status'] || 'Active',
        row['created_at'] || '',
      ]);
      
      await this.writeCSV(BOOK_RESERVATIONS_CSV_PATH, headers, rows);
      
      // Note: Book reservations don't have cache, but if added in future, invalidate here
    } catch (error) {
      console.error('Error cancelling book reservation:', error);
      throw error;
    }
  }

  // Reservation operations - not implemented in CSV yet
  async getReservations(date?: string, time?: string): Promise<Reservation[]> {
    // TODO: Implement reservations CSV if needed
    return [];
  }

  async createReservation(reservation: Omit<Reservation, 'timestamp'>): Promise<void> {
    // TODO: Implement reservations CSV if needed
    console.log('Reservation created (not saved to CSV):', reservation);
  }

  async getUserReservations(telegramId: string): Promise<Reservation[]> {
    // TODO: Implement reservations CSV if needed
    return [];
  }

  async cancelReservation(telegramId: string, date: string, time: string): Promise<void> {
    // TODO: Implement reservations CSV if needed
    console.log('Reservation cancelled (not saved to CSV):', { telegramId, date, time });
  }

  // Subscriber operations removed - subscribers are handled via Telegram channel link

  // Get all events and reservations for reminder system
  async getAllEventsForReminders(): Promise<Event[]> {
    const events = await this.getEvents();
    return events.filter(e => e.status === 'open');
  }

  async getAllReservationsForReminders(): Promise<Reservation[]> {
    return this.getReservations();
  }
}

