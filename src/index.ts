import { Bot, Context, Keyboard } from "grammy";
import express from "express";
import { limit } from "@grammyjs/ratelimiter";
import { config } from "./config";
import { getSession, updateSessionState, clearSession } from "./utils/session";
import {
  getMainMenuKeyboard,
  getPeopleCountKeyboard,
  getEventsMenuKeyboard,
  getBooksMenuKeyboard,
  getReservationsMenuKeyboard,
  getBackToMenuKeyboard,
} from "./utils/keyboards";
import * as eventHandlers from "./handlers/events";
import * as bookHandlers from "./handlers/books";
import * as reservationHandlers from "./handlers/reservations";
import * as subscribeHandlers from "./handlers/subscribe";
import * as adminHandlers from "./handlers/admin";
import { ReminderService } from "./services/reminders";
import { SheetsService } from "./services/sheets";

const sheetsService = new SheetsService();

// Validation function for callback data
function validateEventId(eventId: string): boolean {
  return (
    /^[a-zA-Z0-9_-]+$/.test(eventId) &&
    eventId.length > 0 &&
    eventId.length <= 100
  );
}

function validateDate(date: string): boolean {
  return /^\d{2}\.\d{2}\.\d{4}$/.test(date) && date.length <= 20;
}

function validateTime(time: string): boolean {
  return /^\d{2}:\d{2}$/.test(time) && time.length <= 10;
}

function validateName(name: string): boolean {
  return (
    /^[a-zA-Zа-яА-ЯёЁ0-9\s_-]+$/.test(name) &&
    name.length > 0 &&
    name.length <= 200
  );
}

const bot = new Bot(config.telegramToken);

// Rate limiting middleware
const limiter = limit({
  timeFrame: 2000, // 2 seconds
  limit: 5, // 5 messages per timeFrame
  onLimitExceeded: async (ctx: Context) => {
    try {
      if ("reply" in ctx && typeof ctx.reply === "function") {
        await ctx.reply(
          "Слишком много запросов. Пожалуйста, подождите немного."
        );
      }
    } catch (error) {
      // Ignore errors in rate limiter
    }
  },
});

bot.use(limiter);

// Initialize reminder service
const reminderService = new ReminderService(bot);
reminderService.start();

// Start command
bot.command("start", async (ctx: Context) => {
  clearSession(String(ctx.from?.id));
  await ctx.reply(config.welcomeMessage, {
    reply_markup: getMainMenuKeyboard(),
  });
});

// Admin broadcast command
bot.command("broadcast", async (ctx: Context) => {
  const message = ctx.message?.text?.replace("/broadcast", "").trim() || "";
  await adminHandlers.handleBroadcast(ctx, message);
});

// Admin create event command
bot.command("createevent", async (ctx: Context) => {
  await adminHandlers.handleCreateEvent(ctx);
});

// Note: All menu callbacks have been removed - now using keyboard buttons instead
// Only keeping callback handlers for backward compatibility (old messages with inline buttons)
// These will be handled gracefully if called, but new interactions use keyboard

// Text message handlers (for form inputs)
// Handle media messages with helpful hints
bot.on("message:photo", async (ctx: Context) => {
  const user = ctx.from;
  if (!user) return;
  
  const session = getSession(String(user.id));
  if (session.state !== "idle") {
    await ctx.reply("Пожалуйста, отправьте текстовое сообщение.");
  }
});

bot.on("message:video", async (ctx: Context) => {
  const user = ctx.from;
  if (!user) return;
  
  const session = getSession(String(user.id));
  if (session.state !== "idle") {
    await ctx.reply("Пожалуйста, отправьте текстовое сообщение.");
  }
});

bot.on("message:document", async (ctx: Context) => {
  const user = ctx.from;
  if (!user) return;
  
  const session = getSession(String(user.id));
  if (session.state !== "idle") {
    await ctx.reply("Пожалуйста, отправьте текстовое сообщение.");
  }
});

// Text message handlers (for form inputs)
bot.on("message:text", async (ctx: Context) => {
  const user = ctx.from;
  if (!user) {
    return;
  }

  const session = getSession(String(user.id));
  const text = ctx.message?.text?.trim();
  
  
  if (!text || text.length === 0) {
    await ctx.reply("Пожалуйста, отправьте непустое сообщение.");
    return;
  }

  // Check if user clicked "🏠 Главное меню" - this should always break the session and return to home
  if (text === "🏠 Главное меню") {
    clearSession(String(user.id));
    await ctx.reply("Выберите действие:", {
      reply_markup: getMainMenuKeyboard(),
    });
    return;
  }

  // Handle cancel buttons for book reservations (works from any state)
  // This is checked before state-specific handlers to ensure it works from books_menu state
  if (text.startsWith("❌ Отменить: ")) {
    const cancelText = text.replace("❌ Отменить: ", "").trim();
    
    // Try to handle book reservation cancellation first
    try {
      const bookTelegramIdentifier = user.username 
        ? `@${user.username}` 
        : user.id;
      const bookReservations = await sheetsService.getUserBookReservations(bookTelegramIdentifier);
      
      for (const res of bookReservations) {
        if (res.status === "Active") {
          const fullTitle = res.bookTitle.trim();
          const shortTitle = fullTitle.length > 35 ? fullTitle.substring(0, 35) + '...' : fullTitle;
          
          // Match by full title, short title, or partial match (normalize for comparison)
          const normalizedCancelText = cancelText.toLowerCase().trim();
          const normalizedFullTitle = fullTitle.toLowerCase().trim();
          const normalizedShortTitle = shortTitle.toLowerCase().trim();
          
          if (normalizedCancelText === normalizedFullTitle || 
              normalizedCancelText === normalizedShortTitle || 
              normalizedFullTitle.includes(normalizedCancelText) || 
              normalizedCancelText.includes(normalizedFullTitle.substring(0, 30))) {
            await bookHandlers.handleBookReservationCancel(ctx, res.id);
            return;
          }
        }
      }
    } catch (error) {
      // Continue to normal flow if error occurs
    }
    
    // If not a book reservation, try event registration cancellation
    try {
      const eventTelegramIdentifier = user.username
        ? `@${user.username}`
        : user.id;
      const userEventRegistrations = await sheetsService.getUserEventRegistrations(eventTelegramIdentifier);
      const allEvents = await sheetsService.getEvents();
      const eventsMap = new Map(allEvents.map(e => [e.eventId, e]));

      for (const reg of userEventRegistrations) {
        const event = eventsMap.get(reg.eventId);
        if (event) {
          const eventName = event.name.trim();
          const shortName = eventName.length > 35 ? eventName.substring(0, 35) + '...' : eventName;
          const normalizedCancel = cancelText.toLowerCase().trim();
          const normalizedName = eventName.toLowerCase().trim();
          const normalizedShort = shortName.toLowerCase().trim();

          if (normalizedCancel === normalizedName ||
              normalizedCancel === normalizedShort ||
              normalizedName.includes(normalizedCancel) ||
              normalizedCancel.includes(normalizedName.substring(0, 30))) {
            await eventHandlers.handleEventCancel(ctx, reg.eventId);
            return;
          }
        }
      }
    } catch (error) {
      // Continue to normal flow
    }
  }

  // Handle "use name" button before state-specific handlers
  if (text === "✅ Использовать это имя") {
    if (session.state === "event_registration" && session.data?.prefilledName) {
      await eventHandlers.handleEventUseName(ctx, session.data.prefilledName);
      return;
    } else if (session.state === "reservation_name" && session.data?.prefilledName) {
      await reservationHandlers.handleReservationUseName(ctx, session.data.prefilledName);
      return;
    } else if (session.state === "book_reserve_name" && session.data?.prefilledName) {
      const prefilledName = session.data.prefilledName;
      const words = prefilledName.trim().split(/\s+/).filter((w: string) => w.length > 0);
      if (words.length >= 2) {
        await bookHandlers.handleBookReserveNameInput(ctx, prefilledName);
        return;
      } else {
        await ctx.reply(
          'Предзаполненное имя не содержит фамилию. Пожалуйста, введите имя и фамилию:',
          { reply_markup: getBackToMenuKeyboard() }
        );
        return;
      }
    }
  }

  // Handle different session states
  switch (session.state) {
    case "event_registration":
      await eventHandlers.handleEventNameInput(ctx, text);
      break;

    case "event_registration_phone":
      await eventHandlers.handleEventPhoneInput(ctx, text);
      break;

    case "book_request_query":
      await bookHandlers.handleBookQueryInput(ctx, text);
      break;

    case "book_request_name":
      await bookHandlers.handleBookRequestNameInput(ctx, text);
      break;

    case "book_request_phone":
      await bookHandlers.handleBookRequestPhoneInput(ctx, text);
      break;

    case "book_reserve_name":
      await bookHandlers.handleBookReserveNameInput(ctx, text);
      break;

    case "book_reserve_phone":
      if (text === "◀️ Назад") {
        // Go back to name input
        if (!ctx.from?.id) return;
        const session = getSession(String(ctx.from.id));
        const book = session.data?.bookData;
        if (book) {
          updateSessionState(String(ctx.from.id), "book_reserve_name", {
            bookData: book,
            prefilledName: session.data?.prefilledName,
          });
          const keyboard = new Keyboard();
          if (session.data?.prefilledName) {
            keyboard.text(`✅ Использовать: ${session.data.prefilledName}`);
            keyboard.row();
          }
          keyboard.text("◀️ Назад").row().text("🏠 Главное меню").resized();
          await ctx.reply("Введите ваше имя:", { reply_markup: keyboard });
        } else {
          await ctx.reply("Выберите действие:", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(ctx.from.id));
        }
      } else if (text === "🏠 Главное меню") {
        await ctx.reply("Выберите действие:", {
          reply_markup: getMainMenuKeyboard(),
        });
        if (ctx.from?.id) clearSession(String(ctx.from.id));
      } else {
        await bookHandlers.handleBookReservePhoneInput(ctx, text);
      }
      break;

    case "book_reserve_quantity":
      if (text === "◀️ Назад") {
        // Go back to phone input
        if (!ctx.from?.id) return;
        const session = getSession(String(ctx.from.id));
        const name = session.data?.name;
        if (name) {
          updateSessionState(String(ctx.from.id), "book_reserve_phone", {
            name,
            bookData: session.data?.bookData,
          });
          const keyboard = new Keyboard()
            .text("◀️ Назад")
            .row()
            .text("🏠 Главное меню")
            .resized();
          await ctx.reply("Введите номер телефона:", {
            reply_markup: keyboard,
          });
        } else {
          await ctx.reply("Выберите действие:", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(ctx.from.id));
        }
      } else if (text === "🏠 Главное меню") {
        await ctx.reply("Выберите действие:", {
          reply_markup: getMainMenuKeyboard(),
        });
        if (ctx.from?.id) clearSession(String(ctx.from.id));
      } else if (/^[0-9]$/.test(text)) {
        await bookHandlers.handleBookReserveQuantity(ctx, text);
      } else {
        await ctx.reply("Пожалуйста, выберите количество из списка.");
      }
      break;

    case "book_select_single":
      // User clicked "Забронировать эту книгу" button
      if (text === "📚 Забронировать эту книгу") {
        await bookHandlers.handleBookReserve(ctx);
      } else if (text === "◀️ Главное меню") {
        await ctx.reply("Выберите действие:", {
          reply_markup: getMainMenuKeyboard(),
        });
        if (ctx.from?.id) clearSession(String(ctx.from.id));
      } else {
        await ctx.reply("Пожалуйста, используйте кнопки ниже.");
      }
      break;

    case "book_select_multiple":
      // User selected a book number
      if (/^[0-9]$/.test(text)) {
        await bookHandlers.handleBookSelectFromKeyboard(ctx, text);
      } else if (text === "◀️ Главное меню") {
        await ctx.reply("Выберите действие:", {
          reply_markup: getMainMenuKeyboard(),
        });
        if (ctx.from?.id) clearSession(String(ctx.from.id));
      } else {
        await ctx.reply("Пожалуйста, выберите номер книги из списка.");
      }
      break;

    case "book_reserve_selected":
      // User clicked "Забронировать эту книгу" button after selecting
      if (text === "📚 Забронировать эту книгу") {
        await bookHandlers.handleBookReserve(ctx);
      } else if (text === "◀️ Назад к поиску") {
        await bookHandlers.handleBookRequest(ctx);
      } else if (text === "🏠 Главное меню") {
        await ctx.reply("Выберите действие:", {
          reply_markup: getMainMenuKeyboard(),
        });
        if (ctx.from?.id) clearSession(String(ctx.from.id));
      } else {
        await ctx.reply("Пожалуйста, используйте кнопки ниже.");
      }
      break;

    case "reservation_name":
      await reservationHandlers.handleReservationNameInput(ctx, text);
      break;

    case "reservation_phone":
      await reservationHandlers.handleReservationPhoneInput(ctx, text);
      break;

    case "admin_create_event_template":
      await adminHandlers.handleCreateEventTemplateInput(ctx, text);
      break;

    case "event_selected":
      if (text === "✅ Записаться") {
        const eventId = session.data?.eventId;
        if (eventId) {
          await eventHandlers.handleEventRegister(ctx, eventId);
        } else {
          await ctx.reply("Ошибка: мероприятие не найдено.", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        }
      } else if (text === "◀️ Назад к списку") {
        await eventHandlers.handleEventsList(ctx);
      } else if (text === "🏠 Главное меню") {
        await ctx.reply("Выберите действие:", {
          reply_markup: getMainMenuKeyboard(),
        });
        clearSession(String(user.id));
      } else {
        await ctx.reply("Пожалуйста, используйте кнопки ниже.");
      }
      break;

    case "event_calendar":
      if (text === "📅 Добавить в календарь") {
        const eventId = session.data?.eventId;
        if (eventId) {
          await eventHandlers.handleEventCalendar(ctx, eventId);
        } else {
          await ctx.reply("Ошибка: мероприятие не найдено.", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        }
      } else if (text === "📅 Google Calendar") {
        // Handle Google Calendar button click - send URL directly
        const googleCalendarUrl = session.data?.googleCalendarUrl;
        const eventId = session.data?.eventId;
        if (googleCalendarUrl) {
          await ctx.reply(
            `📅 Добавить в Google Calendar:\n\n${googleCalendarUrl}\n\nНажмите на ссылку выше, чтобы добавить мероприятие в календарь.`,
            { reply_markup: getBackToMenuKeyboard() }
          );
        } else if (eventId) {
          // Regenerate URL if not in session
          await eventHandlers.handleEventCalendar(ctx, eventId);
        } else {
          await ctx.reply("Ошибка: мероприятие не найдено.", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        }
      } else if (text === "📥 Скачать iCal файл") {
        const eventId = session.data?.eventId;
        if (eventId) {
          await eventHandlers.handleEventICalDownload(ctx, eventId);
        } else {
          await ctx.reply("Ошибка: мероприятие не найдено.", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        }
      } else if (text === "🏠 Главное меню") {
        await ctx.reply("Выберите действие:", {
          reply_markup: getMainMenuKeyboard(),
        });
        clearSession(String(user.id));
      } else {
        await ctx.reply("Пожалуйста, используйте кнопки ниже.");
      }
      break;

    case "reservation_people":
      if (text === "◀️ Назад") {
        const date = session.data?.date;
        if (date) {
          await reservationHandlers.handleReservationDateSelect(ctx, date);
        } else {
          await ctx.reply("Выберите действие:", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        }
      } else if (text === "🏠 Главное меню") {
        await ctx.reply("Выберите действие:", {
          reply_markup: getMainMenuKeyboard(),
        });
        clearSession(String(user.id));
      } else if (/^[1-8]$/.test(text)) {
        const date = session.data?.date;
        const time = session.data?.time;
        if (date && time) {
          await reservationHandlers.handleReservationPeopleSelect(
            ctx,
            date,
            time,
            parseInt(text)
          );
        } else {
          await ctx.reply("Ошибка: данные не найдены.", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        }
      } else {
        await ctx.reply("Пожалуйста, выберите количество человек от 1 до 8.");
      }
      break;

    case "reservation_cancel_confirm":
      if (text === "✅ Подтвердить отмену") {
        const date = session.data?.cancelDate;
        const time = session.data?.cancelTime;
        if (date && time) {
          await reservationHandlers.handleReservationCancel(ctx, date, time);
        } else {
          await ctx.reply("Ошибка: данные не найдены.", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        }
      } else if (text === "❌ Отмена" || text === "🏠 Главное меню") {
        await reservationHandlers.handleMyReservations(ctx);
        clearSession(String(user.id));
      } else {
        await ctx.reply("Пожалуйста, используйте кнопки ниже.");
      }
      break;

    default:
      // Handle main menu buttons
      if (text === "📅 Записаться на мероприятие") {
        await eventHandlers.handleEventsMenu(ctx);
      } else if (text === "🪑 Забронировать стол") {
        // Check if this is from reservations menu or main menu
        if (session.state === "reservation_menu") {
          // This is from reservations menu
          await reservationHandlers.handleReservationDateMenu(ctx);
        } else {
          // This is from main menu
          await reservationHandlers.handleReservationMenu(ctx);
        }
      } else if (text === "🔔 Подписаться на новинки") {
        await subscribeHandlers.handleSubscribeMenu(ctx);
      } else if (text === "📅 Выбрать мероприятие") {
        await eventHandlers.handleEventsList(ctx);
      } else if (text === "📋 Мои записи") {
        await eventHandlers.handleMyRegistrations(ctx);
      } else if (text === "📋 Мои бронирования столов") {
        await reservationHandlers.handleMyReservations(ctx);
      } else if (text === "📚 Запросить книгу") {
        try {
          // Check if this is from books menu or main menu
          if (session.state === "books_menu") {
            // This is from books menu
            await bookHandlers.handleBookRequest(ctx);
          } else {
            // This is from main menu
            await bookHandlers.handleBookRequestMenu(ctx);
          }
        } catch (error) {
          try {
            await ctx.reply('Произошла ошибка. Попробуйте позже.');
          } catch (e) {
          }
        }
      } else if (text === "📚 Мои бронирования книг") {
        await bookHandlers.handleMyBookReservations(ctx);
      } else if (text.startsWith("❌ Отменить: ")) {
        // Handle book reservation cancellation from default state (books_menu or idle)
        const cancelText = text.replace("❌ Отменить: ", "").trim();
        const bookTelegramIdentifier = user.username 
          ? `@${user.username}` 
          : user.id;
        const bookReservations = await sheetsService.getUserBookReservations(bookTelegramIdentifier);
        
        let found = false;
        for (const res of bookReservations) {
          if (res.status === "Active") {
            const fullTitle = res.bookTitle.trim();
            const shortTitle = fullTitle.length > 35 ? fullTitle.substring(0, 35) + '...' : fullTitle;
            
            // Match by full title, short title, or partial match
            if (cancelText === fullTitle || cancelText === shortTitle || 
                fullTitle.includes(cancelText) || cancelText.includes(fullTitle.substring(0, 30))) {
              await bookHandlers.handleBookReservationCancel(ctx, res.id);
              found = true;
              break;
            }
          }
        }
        
        if (!found) {
          await ctx.reply("Бронирование не найдено.", {
            reply_markup: getBackToMenuKeyboard(),
          });
        }
      } else if (text === "🏠 Главное меню") {
        await ctx.reply("Выберите действие:", {
          reply_markup: getMainMenuKeyboard(),
        });
        clearSession(String(user.id));
      } else if (text === "✅ Использовать это имя") {
        // Handle use name button for events
        if (
          session.state === "event_registration" &&
          session.data?.prefilledName
        ) {
          await eventHandlers.handleEventUseName(
            ctx,
            session.data.prefilledName
          );
        } else if (
          session.state === "reservation_name" &&
          session.data?.prefilledName
        ) {
          await reservationHandlers.handleReservationUseName(
            ctx,
            session.data.prefilledName
          );
        } else         if (
          session.state === "book_reserve_name" &&
          session.data?.prefilledName
        ) {
          // Check if prefilled name has both first and last name
          const prefilledName = session.data.prefilledName;
          const words = prefilledName.trim().split(/\s+/).filter((w: string) => w.length > 0);
          if (words.length >= 2) {
            await bookHandlers.handleBookReserveNameInput(
              ctx,
              prefilledName
            );
          } else {
            await ctx.reply(
              'Предзаполненное имя не содержит фамилию. Пожалуйста, введите имя и фамилию:',
              { reply_markup: getBackToMenuKeyboard() }
            );
          }
        } else {
          await ctx.reply("Ошибка: имя не найдено.", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        }
      } else if (text === "✅ Подписаться") {
        await subscribeHandlers.handleSubscribeConfirm(ctx);
      } else if (text === "📅 Добавить в календарь") {
        // Try to get eventId from session
        let eventId = session.data?.eventId;
        
        // If not in session, try to get from my_registrations state
        if (!eventId && session.state === "my_registrations" && session.data?.registrations) {
          const registrations = session.data.registrations as Array<{ eventId: string; name: string }>;
          // Use the first registration's eventId, or prompt user to select
          if (registrations.length === 1) {
            eventId = registrations[0].eventId;
          } else if (registrations.length > 1) {
      await ctx.reply(
              "У вас несколько регистраций. Пожалуйста, выберите мероприятие из списка 'Мои записи' и нажмите на него, затем используйте кнопку '📅 Добавить в календарь'.",
              { reply_markup: getEventsMenuKeyboard() }
            );
            return;
          }
        }
        
        if (eventId) {
          await eventHandlers.handleEventCalendar(ctx, eventId);
        } else {
          await ctx.reply("Ошибка: мероприятие не найдено. Пожалуйста, выберите мероприятие из списка.", {
            reply_markup: getEventsMenuKeyboard(),
          });
        }
      } else if (session.state === "events_list") {
        // Check if text matches an event name from the list
        const eventsList = session.data?.eventsList || [];
        // Try exact match first, then partial match
        let matchedEvent = eventsList.find((e: any) => e.name === text);
        if (!matchedEvent) {
          matchedEvent = eventsList.find((e: any) => {
            const eventNameLower = e.name.toLowerCase();
            const textLower = text.toLowerCase();
            return (
              eventNameLower.includes(textLower) ||
              textLower.includes(eventNameLower.substring(0, 30))
            );
          });
        }
        if (matchedEvent) {
          // Save eventId to session for calendar button
          if (user) {
            updateSessionState(String(user.id), 'event_selected', { eventId: matchedEvent.eventId });
          }
          await eventHandlers.handleEventSelect(ctx, matchedEvent.eventId);
        } else if (text === "🏠 Главное меню") {
          await ctx.reply("Выберите действие:", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        } else {
          await ctx.reply("Пожалуйста, выберите мероприятие из списка выше.");
        }
      } else if (session.state === "reservation_date") {
        if (text === "🏠 Главное меню") {
          await ctx.reply("Выберите действие:", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        } else {
          // Check if text matches a date from the list
          const dates = session.data?.dates || [];
          if (dates.includes(text)) {
            await reservationHandlers.handleReservationDateSelect(ctx, text);
          } else {
            await ctx.reply("Пожалуйста, выберите дату из списка выше.");
          }
        }
      } else if (session.state === "reservation_time") {
        if (text === "◀️ Назад") {
          const date = session.data?.date;
          if (date) {
            await reservationHandlers.handleReservationDateSelect(ctx, date);
          } else {
            await reservationHandlers.handleReservationMenu(ctx);
          }
        } else if (text === "🏠 Главное меню") {
          await ctx.reply("Выберите действие:", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        } else if (text === "15:00" || text === "17:00" || text === "19:00") {
          const date = session.data?.date;
          if (date) {
            await reservationHandlers.handleReservationTimeSelect(
              ctx,
              date,
              text
            );
          } else {
            await ctx.reply("Ошибка: дата не найдена.", {
              reply_markup: getMainMenuKeyboard(),
            });
            clearSession(String(user.id));
          }
        } else {
          await ctx.reply("Пожалуйста, выберите время из списка.");
        }
      } else if (session.state === "my_registrations") {
        // Handle cancellation from my registrations
        if (text.startsWith("❌ Отменить: ")) {
          const registrations = session.data?.registrations as Array<{ eventId: string; name: string }> | undefined;
          if (registrations) {
            const cancelText = text.replace("❌ Отменить: ", "").trim();
            
            // Try to find matching registration by name (exact or partial match)
            for (const reg of registrations) {
              const regName = reg.name.trim();
              const shortName = regName.length > 35 ? regName.substring(0, 35) + '...' : regName;
              
              if (cancelText === regName || cancelText === shortName || 
                  regName.includes(cancelText) || cancelText.includes(regName.substring(0, 30))) {
                await eventHandlers.handleEventCancel(ctx, reg.eventId);
                return;
              }
            }
          }
          
          // If not found in session, try fallback
          await ctx.reply("Мероприятие не найдено. Попробуйте обновить список.", {
            reply_markup: getEventsMenuKeyboard(),
          });
        } else if (text === "🏠 Главное меню") {
          await ctx.reply("Выберите действие:", {
            reply_markup: getMainMenuKeyboard(),
          });
          clearSession(String(user.id));
        } else {
          await ctx.reply("Пожалуйста, используйте кнопки ниже.");
        }
      } else if (session.state === "idle") {
        // Check if it's a cancel button for registrations/reservations
        if (text.startsWith("❌ Отменить: ")) {
          // Handle event cancellation - fallback for other states
          const fallbackSession = getSession(String(user.id));
          if (fallbackSession.state === "my_registrations" && fallbackSession.data?.registrations) {
            const registrations = session.data.registrations as Array<{ eventId: string; name: string }>;
            const cancelText = text.replace("❌ Отменить: ", "").trim();
            
            // Try to find matching registration by name (exact or partial match)
            for (const reg of registrations) {
              const regName = reg.name.trim();
              const shortName = regName.length > 35 ? regName.substring(0, 35) + '...' : regName;
              
              if (cancelText === regName || cancelText === shortName || 
                  regName.includes(cancelText) || cancelText.includes(regName.substring(0, 30))) {
                await eventHandlers.handleEventCancel(ctx, reg.eventId);
                return;
              }
            }
          }
          
          // Fallback: try to find by fetching from API
          const events = await sheetsService.getEvents();
          const eventsMap = new Map(events.map((e: any) => [e.eventId, e]));
          // Get username or use ID as fallback
          const telegramIdentifier = user.username 
            ? `@${user.username}` 
            : user.id;
          const userRegistrations = await sheetsService.getUserEventRegistrations(telegramIdentifier);

          for (const reg of userRegistrations) {
            const event = eventsMap.get(reg.eventId);
            if (event) {
              const eventName = (event as any).name;
              const cancelText = text.replace("❌ Отменить: ", "").trim();
              if (cancelText === eventName || eventName.includes(cancelText) || cancelText.includes(eventName.substring(0, 30))) {
                await eventHandlers.handleEventCancel(ctx, reg.eventId);
                return;
              }
            }
          }

          // Handle reservation cancellation
          // Get username or use ID as fallback
          const reservationTelegramIdentifier = user.username 
            ? `@${user.username}` 
            : user.id;
          const userReservations = await sheetsService.getUserReservations(reservationTelegramIdentifier);
          for (const res of userReservations) {
            if (text.includes(`${res.date} ${res.time}`)) {
              await reservationHandlers.handleReservationCancel(
                ctx,
                res.date,
                res.time
              );
              return;
            }
          }

          // Handle book reservation cancellation (fallback - should already be handled above)
          // Get username or use ID as fallback
          const bookTelegramIdentifier = user.username 
            ? `@${user.username}` 
            : user.id;
          const bookReservations = await sheetsService.getUserBookReservations(bookTelegramIdentifier);
          for (const res of bookReservations) {
            if (res.status === "Active") {
              const fullTitle = res.bookTitle.trim();
              const shortTitle = fullTitle.length > 35 ? fullTitle.substring(0, 35) + '...' : fullTitle;
              const cancelText = text.replace("❌ Отменить: ", "").trim();
              
              // Normalize for comparison
              const normalizedCancelText = cancelText.toLowerCase().trim();
              const normalizedFullTitle = fullTitle.toLowerCase().trim();
              const normalizedShortTitle = shortTitle.toLowerCase().trim();
              
              if (normalizedCancelText === normalizedFullTitle || 
                  normalizedCancelText === normalizedShortTitle || 
                  normalizedFullTitle.includes(normalizedCancelText) || 
                  normalizedCancelText.includes(normalizedFullTitle.substring(0, 30))) {
                await bookHandlers.handleBookReservationCancel(ctx, res.id);
                return;
              }
            }
          }
        }

        // If not handled, show main menu
        await ctx.reply("Пожалуйста, выберите действие из меню:", {
          reply_markup: getMainMenuKeyboard(),
        });
      }
      break;
  }
});

// Error handling
bot.catch((err) => {
  const ctx = err.ctx;
  const e = err.error;
  
  // Log error without sensitive data
  const errorMessage = e instanceof Error ? e.message : String(e);
  const errorStack = e instanceof Error ? e.stack : undefined;
  if (errorStack) {
  }

  // Try to send error message to user
  ctx
    .reply(
      "Произошла ошибка. Пожалуйста, попробуйте позже или вернитесь в главное меню.",
      {
    reply_markup: getMainMenuKeyboard(),
      }
    )
});

// Start bot
async function startBot() {
  try {
    if (config.webhookUrl) {
      // Webhook mode - initialize bot first
      await bot.init();
      
      const webhookInfo = await bot.api.getWebhookInfo();
      if (webhookInfo.url !== config.webhookUrl) {
        await bot.api.setWebhook(config.webhookUrl);
      }
      
      // Start web server for webhook
      const app = express();
      app.use(express.json());
      
      app.post("/webhook", async (req, res) => {
        try {
          await bot.handleUpdate(req.body);
          res.sendStatus(200);
        } catch (error) {
          res.sendStatus(500);
        }
      });
      
      app.listen(config.port, () => {
      });
    } else {
      // Long polling mode
      await bot.start();
    }
  } catch (error) {
    process.exit(1);
  }
}

startBot();
