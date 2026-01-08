import cron from 'node-cron';
import { Bot } from 'grammy';
import { SheetsService } from './sheets';
import { parseDate, parseTelegramId } from '../utils/validation';

interface ReminderRecord {
  key: string;
  timestamp: number;
}

export class ReminderService {
  private bot: Bot;
  private sheetsService: SheetsService;
  private sentReminders: Map<string, number> = new Map();

  constructor(bot: Bot) {
    this.bot = bot;
    this.sheetsService = new SheetsService();
  }

  start() {
    // Run every hour
    cron.schedule('0 * * * *', async () => {
      await this.checkAndSendReminders();
    });

    console.log('Reminder service started');
  }

  private async checkAndSendReminders() {
    try {
      await this.checkEventReminders();
      await this.checkReservationReminders();
    } catch (error) {
      console.error('Error checking reminders:', error);
    }
  }

  private async checkEventReminders() {
    try {
      const events = await this.sheetsService.getAllEventsForReminders();
      const now = new Date();

      // Clean old reminders (older than 48 hours)
      this.clearOldReminders();

      for (const event of events) {
        const reminderKey = `event:${event.eventId}`;
        if (this.sentReminders.has(reminderKey)) {
          continue;
        }

        const eventDate = parseDate(event.date);
        if (!eventDate) continue;

        // Combine date and time
        const timeParts = event.time.split(':');
        if (timeParts.length !== 2) {
          console.error(`Invalid time format: ${event.time}`);
          continue;
        }
        const [hours, minutes] = timeParts.map(Number);
        if (isNaN(hours) || isNaN(minutes)) {
          console.error(`Invalid time values: ${event.time}`);
          continue;
        }
        eventDate.setHours(hours, minutes, 0, 0);

        // Check if event is approximately 24 hours away (within 1 hour window)
        const diffMs = eventDate.getTime() - now.getTime();
        const diffHours = diffMs / (1000 * 60 * 60);

        if (diffHours >= 23 && diffHours <= 25) {
          // Send reminders to all registered users
          const registrations = await this.sheetsService.getEventRegistrations(event.eventId);
          
          let sentCount = 0;
          for (const reg of registrations) {
            if (reg.status === 'Registered') {
              try {
                // Create unique reminder key per user to avoid duplicates
                const userReminderKey = `event:${event.eventId}:${reg.telegramId}`;
                if (this.sentReminders.has(userReminderKey)) {
                  continue; // Already sent to this user
                }

                // Try to parse telegramId - could be username (@username) or user_ID format
                const telegramId = parseTelegramId(reg.telegramId);
                if (!telegramId) {
                  // If it's a username format, we can't send reminder (need numeric ID)
                  // Skip reminders for username-only registrations
                  console.warn(`Cannot send reminder to username: ${reg.telegramId} (need numeric ID)`);
                  continue;
                }
                
                await this.bot.api.sendMessage(
                  telegramId,
                  `🔔 Напоминание о мероприятии!\n\n` +
                  `Мероприятие: ${event.name}\n` +
                  `Дата и время: ${event.date} ${event.time}\n` +
                  `Описание: ${event.description}\n\n` +
                  `До встречи! 🎉`
                );
                
                this.sentReminders.set(userReminderKey, now.getTime());
                sentCount++;
              } catch (error) {
                console.error(`Error sending reminder to ${reg.telegramId}:`, error);
              }
            }
          }

          // Mark event as processed if we sent at least one reminder
          if (sentCount > 0) {
            this.sentReminders.set(reminderKey, now.getTime());
          }
        }
      }
    } catch (error) {
      console.error('Error checking event reminders:', error);
    }
  }

  private async checkReservationReminders() {
    try {
      const reservations = await this.sheetsService.getAllReservationsForReminders();
      const now = new Date();

      // Clean old reminders (older than 48 hours)
      this.clearOldReminders();

      for (const reservation of reservations) {
        if (reservation.status !== 'Active') continue;

        const reminderKey = `reservation:${reservation.date}:${reservation.time}:${reservation.telegramId}`;
        if (this.sentReminders.has(reminderKey)) {
          continue;
        }

        const reservationDate = parseDate(reservation.date);
        if (!reservationDate) continue;

        // Combine date and time
        const timeParts = reservation.time.split(':');
        if (timeParts.length !== 2) {
          console.error(`Invalid time format: ${reservation.time}`);
          continue;
        }
        const [hours, minutes] = timeParts.map(Number);
        if (isNaN(hours) || isNaN(minutes)) {
          console.error(`Invalid time values: ${reservation.time}`);
          continue;
        }
        reservationDate.setHours(hours, minutes, 0, 0);

        // Check if reservation is approximately 24 hours away
        const diffMs = reservationDate.getTime() - now.getTime();
        const diffHours = diffMs / (1000 * 60 * 60);

        if (diffHours >= 23 && diffHours <= 25) {
          const telegramId = parseTelegramId(reservation.telegramId);
          if (!telegramId) {
            console.error(`Invalid telegramId for reservation reminder: ${reservation.telegramId}`);
            continue;
          }
          
          try {
            await this.bot.api.sendMessage(
              telegramId,
              `🔔 Напоминание о бронировании!\n\n` +
              `Дата и время: ${reservation.date} ${reservation.time}\n` +
              `Количество человек: ${reservation.people}\n\n` +
              `Ждем вас! 🪑`
            );
          } catch (error) {
            console.error(`Error sending reservation reminder to ${telegramId}:`, error);
          }

          this.sentReminders.set(reminderKey, now.getTime());
        }
      }
    } catch (error) {
      console.error('Error checking reservation reminders:', error);
    }
  }

  // Clear old reminders (events/reservations that have passed)
  private clearOldReminders() {
    const now = Date.now();
    const keysToRemove: string[] = [];
    const MAX_AGE_MS = 48 * 60 * 60 * 1000; // 48 hours
    
    this.sentReminders.forEach((timestamp, key) => {
      // Remove reminders older than 48 hours
      if (now - timestamp > MAX_AGE_MS) {
        keysToRemove.push(key);
      }
    });

    keysToRemove.forEach(key => this.sentReminders.delete(key));
  }
}


