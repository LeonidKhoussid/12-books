export function validatePhone(phone: string): boolean {
  // Format: +7(000)000-00-00
  const phoneRegex = /^\+7\(\d{3}\)\d{3}-\d{2}-\d{2}$/;
  return phoneRegex.test(phone);
}

export function formatPhone(phone: string): string | null {
  // Remove all non-digits
  const digits = phone.replace(/\D/g, '');
  
  // Check if it's a Russian number starting with 7 or 8
  if (digits.length === 11) {
    if (digits.startsWith('8')) {
      const formatted = `+7(${digits.slice(1, 4)})${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9)}`;
      return formatted;
    } else if (digits.startsWith('7')) {
      const formatted = `+7(${digits.slice(1, 4)})${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9)}`;
      return formatted;
    }
  } else if (digits.length === 10) {
    // Assume it's a number without country code
    const formatted = `+7(${digits.slice(0, 3)})${digits.slice(3, 6)}-${digits.slice(6, 8)}-${digits.slice(8)}`;
    return formatted;
  }
  
  return null;
}

export function validateName(name: string): boolean {
  return name.trim().length >= 2 && name.trim().length <= 100;
}

export function validateFullName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 100) {
    return false;
  }
  // Check if name contains at least 2 words (first name and last name)
  const words = trimmed.split(/\s+/).filter(word => word.length > 0);
  return words.length >= 2;
}

export function validatePeopleCount(count: number): boolean {
  return count >= 1 && count <= 8;
}

export function formatDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}.${month}.${year}`;
}

export function parseDate(dateStr: string): Date | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  
  const trimmed = dateStr.trim();
  
  // Try format: YYYY-MM-DD (ISO format from Google Sheets)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1]);
    const month = parseInt(isoMatch[2]) - 1; // Month is 0-indexed
    const day = parseInt(isoMatch[3]);
    
    if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
      const date = new Date(year, month, day);
      if (date.getFullYear() === year && date.getMonth() === month && date.getDate() === day) {
        return date;
      }
    }
  }
  
  // Try format: DD.MM.YYYY (legacy format)
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    const day = parseInt(parts[0]);
    const month = parseInt(parts[1]) - 1;
    const year = parseInt(parts[2]);
    
    if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
      const date = new Date(year, month, day);
      if (date.getDate() === day && date.getMonth() === month && date.getFullYear() === year) {
        return date;
      }
    }
  }
  
  return null;
}

export function isWeekday(date: Date): boolean {
  const day = date.getDay();
  return day >= 1 && day <= 4; // Monday = 1, Thursday = 4
}

export function isValidReservationTime(time: string): boolean {
  const validTimes = ['15:00', '17:00', '19:00'];
  return validTimes.includes(time);
}

/**
 * Checks if a time slot is still available based on current time
 * For today's date, filters out time slots that have already passed
 */
export function isTimeSlotAvailable(time: string, date: Date, currentTime: Date = new Date()): boolean {
  if (!isValidReservationTime(time)) {
    return false;
  }

  // Parse time slot (e.g., "15:00" -> hours: 15, minutes: 0)
  const [hours, minutes] = time.split(':').map(Number);
  if (isNaN(hours) || isNaN(minutes)) {
    return false;
  }

  // Check if the date is today
  const today = new Date(currentTime);
  today.setHours(0, 0, 0, 0);
  
  const checkDate = new Date(date);
  checkDate.setHours(0, 0, 0, 0);
  
  const isToday = today.getTime() === checkDate.getTime();

  if (!isToday) {
    // For future dates, all valid time slots are available
    return true;
  }

  // For today, check if the time slot hasn't passed yet
  // Create slot time using today's date
  const slotTime = new Date(today);
  slotTime.setHours(hours, minutes, 0, 0);

  return currentTime < slotTime;
}

/**
 * Filters available time slots based on current time
 * For today's date, removes slots that have already passed
 */
export function getAvailableTimeSlots(date: Date, bookedTimes: Set<string>, currentTime: Date = new Date()): string[] {
  const allTimeSlots = ['15:00', '17:00', '19:00'];
  
  return allTimeSlots.filter(time => {
    // Filter out booked times
    if (bookedTimes.has(time)) {
      return false;
    }
    
    // Filter out past times for today
    return isTimeSlotAvailable(time, date, currentTime);
  });
}

/**
 * Validates and parses Telegram ID
 * Returns null if invalid, otherwise returns the parsed number
 * Supports formats: numeric ID, "user_ID", "@username" (returns null for username)
 */
export function parseTelegramId(id: string): number | null {
  if (!id || typeof id !== 'string') {
    return null;
  }
  
  const trimmed = id.trim();
  if (!trimmed) {
    return null;
  }
  
  // If it's a username (starts with @), we can't extract numeric ID
  if (trimmed.startsWith('@')) {
    return null; // Username format - can't convert to numeric ID
  }
  
  // Check if it's in format "user_ID"
  const userMatch = trimmed.match(/^user_(\d+)$/);
  if (userMatch) {
    const parsed = parseInt(userMatch[1], 10);
    if (!isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  
  // Check if it's a valid numeric string (only digits)
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  
  const parsed = parseInt(trimmed, 10);
  
  // Verify that parsing didn't lose information (e.g., "123abc" -> 123)
  if (isNaN(parsed) || parsed.toString() !== trimmed) {
    return null;
  }
  
  // Telegram IDs should be positive numbers
  if (parsed <= 0) {
    return null;
  }
  
  return parsed;
}
