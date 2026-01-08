import { Context, InputFile } from 'grammy';
import { SheetsService } from '../services/sheets';
import { getSession, updateSessionState, clearSession } from '../utils/session';
import { validateName, validatePhone, formatPhone } from '../utils/validation';
import {
  getEventsListKeyboard,
  getEventKeyboard,
  getBackToMenuKeyboard,
  getMyRegistrationsKeyboard,
  getCalendarKeyboard,
  getUseNameKeyboard,
  getEventsMenuKeyboard,
} from '../utils/keyboards';
import { generateICal, generateGoogleCalendarUrl } from '../utils/calendar';
import { config } from '../config';

const sheetsService = new SheetsService();

export async function handleEventsMenu(ctx: Context) {
  try {
    const user = ctx.from;
    if (user) {
      clearSession(String(user.id));
      updateSessionState(String(user.id), 'events_menu', {});
    }
    
    await ctx.reply(
      '📅 Мероприятия\n\nВыберите действие:',
      { reply_markup: getEventsMenuKeyboard() }
    );
  } catch (error) {
    console.error('Error handling events menu:', error);
    await ctx.reply(
      'Произошла ошибка. Попробуйте позже.',
      { reply_markup: getBackToMenuKeyboard() }
    );
  }
}

export async function handleEventsList(ctx: Context) {
  try {
    const user = ctx.from;
    if (user) {
      clearSession(String(user.id));
    }
    
    const events = await sheetsService.getEvents();
    
    if (events.length === 0) {
      await ctx.reply(
        'К сожалению, сейчас нет доступных мероприятий.\n\nПроверьте позже!',
        { reply_markup: getEventsMenuKeyboard() }
      );
      return;
    }

    // Limit events to prevent too large keyboard (Telegram limit is ~100 buttons)
    const maxEvents = 50;
    const limitedEvents = events.slice(0, maxEvents);
    
    const eventsList = limitedEvents.map(e => ({
      eventId: e.eventId,
      name: `${e.name} (${e.date} ${e.time})`,
    }));

    // Save events list to session for text matching
    if (user) {
      updateSessionState(String(user.id), 'events_list', { eventsList });
    }

    let message = 'Выберите мероприятие для записи:';
    if (events.length > maxEvents) {
      message += `\n\nПоказано ${maxEvents} из ${events.length} мероприятий.`;
    }

    await ctx.reply(
      message,
      { reply_markup: getEventsListKeyboard(eventsList) }
    );
  } catch (error) {
    console.error('Error handling events list:', error);
    await ctx.reply(
      'Произошла ошибка при загрузке мероприятий. Попробуйте позже.',
      { reply_markup: getEventsMenuKeyboard() }
    );
  }
}

export async function handleEventSelect(ctx: Context, eventId: string) {
  try {
    const event = await sheetsService.getEventById(eventId);
    
    if (!event) {
      await ctx.reply('Мероприятие не найдено.', { reply_markup: getBackToMenuKeyboard() });
      return;
    }

    // Check capacity
    const registrations = await sheetsService.getEventRegistrations(eventId);
    const currentCount = registrations.length;
    
    if (event.capacity && currentCount >= event.capacity) {
      await ctx.reply(
        `❌ Регистрация закрыта. Все места заняты.\n\n` +
        `Мероприятие: ${event.name}\n` +
        `Дата: ${event.date} ${event.time}\n` +
        `Описание: ${event.description}`,
        { reply_markup: getBackToMenuKeyboard() }
      );
      return;
    }

    // Check if already registered
    // Get username or use ID as fallback
    const telegramIdentifier = ctx.from?.username 
      ? `@${ctx.from.username}` 
      : ctx.from?.id;
    if (!telegramIdentifier) return;
    const userRegistrations = await sheetsService.getUserEventRegistrations(telegramIdentifier);
    if (userRegistrations.some(r => r.eventId === eventId)) {
      await ctx.reply(
        `Вы уже зарегистрированы на это мероприятие.\n\n` +
        `Мероприятие: ${event.name}\n` +
        `Дата: ${event.date} ${event.time}`,
        { reply_markup: getBackToMenuKeyboard() }
      );
      return;
    }

    // Save eventId to session FIRST, before sending any message
    // This ensures eventId is available when user clicks "Записаться"
    const user = ctx.from;
    if (user) {
      updateSessionState(String(user.id), 'event_selected', { eventId });
    }
    
    let message = `📅 ${event.name}\n\n`;
    message += `📝 Описание: ${event.description}\n`;
    message += `📆 Дата: ${event.date} ${event.time}\n`;
    if (event.capacity) {
      message += `👥 Мест: ${currentCount}/${event.capacity}\n`;
    }
    
    // Try to send photo if poster URL is valid
    if (event.posterUrl) {
      // Clean and validate URL
      const cleanUrl = event.posterUrl.trim().replace(/[\[\]]/g, ''); // Remove brackets
      const urlPattern = /^https?:\/\/.+\.(jpg|jpeg|png|gif|webp)(\?.*)?$/i;
      
      if (urlPattern.test(cleanUrl)) {
        try {
          await ctx.replyWithPhoto(cleanUrl, {
            caption: message,
            reply_markup: getEventKeyboard(eventId),
          });
          return;
        } catch (photoError: any) {
          // If photo fails, fall back to text message
          console.warn('Failed to send photo, falling back to text:', photoError.message);
          // Continue to send text message below
        }
      } else {
        console.warn('Invalid poster URL format:', cleanUrl);
      }
    }
    
    // Send text message (either no poster URL or photo failed)
    await ctx.reply(message, { reply_markup: getEventKeyboard(eventId) });
  } catch (error) {
    console.error('Error handling event select:', error);
    await ctx.reply('Произошла ошибка. Попробуйте позже.', { reply_markup: getBackToMenuKeyboard() });
  }
}

export async function handleEventRegister(ctx: Context, eventId: string) {
  try {
    const user = ctx.from;
    if (!user) return;

    const event = await sheetsService.getEventById(eventId);
    if (!event) {
      await ctx.reply('Мероприятие не найдено.', { reply_markup: getBackToMenuKeyboard() });
      return;
    }

    // Prefill name from Telegram
    const prefilledName = `${user.first_name || ''} ${user.last_name || ''}`.trim();
    
    updateSessionState(String(user.id), 'event_registration', {
      eventId,
      prefilledName,
    });

    await ctx.reply(
      `Для регистрации на мероприятие "${event.name}" нам нужна ваша информация.\n\n` +
      `Пожалуйста, введите ваше имя и фамилию (например: Иван Иванов):`,
      { reply_markup: getBackToMenuKeyboard() }
    );
    
    // Only show "use name" button if prefilled name contains both first and last name
    if (prefilledName) {
      const words = prefilledName.trim().split(/\s+/).filter(word => word.length > 0);
      if (words.length >= 2) {
        updateSessionState(String(user.id), 'event_registration', {
          eventId,
          prefilledName,
        });
        await ctx.reply(
          `Или используйте предзаполненное: ${prefilledName}`,
          { reply_markup: getUseNameKeyboard(prefilledName) }
        );
      }
    }
  } catch (error) {
    console.error('Error handling event register:', error);
    await ctx.reply('Произошла ошибка. Попробуйте позже.', { reply_markup: getBackToMenuKeyboard() });
  }
}

export async function handleEventUseName(ctx: Context, name: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  
  // Validate that prefilled name contains both first and last name
  const trimmedName = name.trim();
  const words = trimmedName.split(/\s+/).filter(word => word.length > 0);
  
  if (words.length < 2) {
    await ctx.reply(
      'Предзаполненное имя не содержит фамилию. Пожалуйста, введите ваше имя и фамилию (например: Иван Иванов):',
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  updateSessionState(String(user.id), 'event_registration_phone', {
    name: trimmedName,
    eventId: session.data?.eventId, // Preserve eventId
  });

  await ctx.reply(
    'Отлично! Теперь введите номер телефона в формате:\n+7(000)000-00-00',
    { reply_markup: getBackToMenuKeyboard() }
  );
}

export async function handleEventNameInput(ctx: Context, name: string) {
  const user = ctx.from;
  if (!user) return;

  // Ignore button text if user accidentally typed it
  if (name === "✅ Использовать это имя" || name.trim() === "✅ Использовать это имя") {
    await ctx.reply(
      'Пожалуйста, введите ваше имя и фамилию (например: Иван Иванов)',
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  // Validate that name contains both first and last name
  const trimmedName = name.trim();
  const words = trimmedName.split(/\s+/).filter(word => word.length > 0);
  
  if (words.length < 2) {
    await ctx.reply(
      'Пожалуйста, введите ваше имя и фамилию (например: Иван Иванов):',
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  if (trimmedName.length < 2 || trimmedName.length > 100) {
    await ctx.reply(
      'Имя должно содержать от 2 до 100 символов. Попробуйте еще раз:',
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  updateSessionState(String(user.id), 'event_registration_phone', {
    name: trimmedName,
    eventId: getSession(String(user.id)).data?.eventId, // Preserve eventId
  });

  await ctx.reply(
    'Отлично! Теперь введите номер телефона в формате:\n+7(000)000-00-00',
    { reply_markup: getBackToMenuKeyboard() }
  );
}

export async function handleEventPhoneInput(ctx: Context, phone: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  if (session.state !== 'event_registration_phone') {
    await ctx.reply('Пожалуйста, начните регистрацию заново.', { reply_markup: getBackToMenuKeyboard() });
    return;
  }

  const formattedPhone = formatPhone(phone);
  if (!formattedPhone || !validatePhone(formattedPhone)) {
    await ctx.reply(
      'Неверный формат телефона. Пожалуйста, введите в формате:\n+7(000)000-00-00\n\nИли просто цифры (10 или 11 цифр).',
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  if (!session.data?.eventId || !session.data?.name) {
    await ctx.reply('Сессия истекла. Пожалуйста, начните регистрацию заново.', {
      reply_markup: getBackToMenuKeyboard(),
    });
    clearSession(String(user.id));
    return;
  }

  const eventId = session.data.eventId;
  const name = session.data.name;

  try {
    // Double-check capacity and registration status before registering (race condition protection)
    const eventToRegister = await sheetsService.getEventById(eventId);
    if (!eventToRegister) {
      await ctx.reply('Мероприятие не найдено.', { reply_markup: getBackToMenuKeyboard() });
      clearSession(String(user.id));
      return;
    }

    const registrations = await sheetsService.getEventRegistrations(eventId);
    const currentCount = registrations.length;
    
    if (eventToRegister.capacity && currentCount >= eventToRegister.capacity) {
      await ctx.reply(
        `❌ Регистрация закрыта. Все места заняты.\n\n` +
        `Мероприятие: ${eventToRegister.name}\n` +
        `Дата: ${eventToRegister.date} ${eventToRegister.time}`,
        { reply_markup: getBackToMenuKeyboard() }
      );
      clearSession(String(user.id));
      return;
    }

    // Check if already registered
    const userRegistrations = await sheetsService.getUserEventRegistrations(String(user.id));
    if (userRegistrations.some(r => r.eventId === eventId)) {
      await ctx.reply(
        `Вы уже зарегистрированы на это мероприятие.\n\n` +
        `Мероприятие: ${eventToRegister.name}\n` +
        `Дата: ${eventToRegister.date} ${eventToRegister.time}`,
        { reply_markup: getBackToMenuKeyboard() }
      );
      clearSession(String(user.id));
      return;
    }

    // Get username, fallback to ID if no username
    const telegramIdentifier = user.username 
      ? `@${user.username}` 
      : `user_${user.id}`;
    
    await sheetsService.registerForEvent({
      telegramId: telegramIdentifier,
      name,
      phone: formattedPhone,
      eventId,
      status: 'Registered',
    });

    const registeredEvent = await sheetsService.getEventById(eventId);
    
    if (!registeredEvent) {
      await ctx.reply('Мероприятие не найдено.', { reply_markup: getBackToMenuKeyboard() });
      clearSession(String(user.id));
      return;
    }

      // Save eventId to session for calendar button (don't clear session yet!)
      updateSessionState(String(user.id), 'event_calendar', { eventId });
      
      await ctx.reply(
        `✅ Вы успешно зарегистрированы на мероприятие!\n\n` +
        `Мероприятие: ${registeredEvent.name}\n` +
        `Дата: ${registeredEvent.date || ''} ${registeredEvent.time || ''}\n` +
        `Ваше имя: ${name}\n` +
        `Телефон: ${formattedPhone}\n\n` +
        `Мы напомним вам за 24 часа до начала мероприятия.`,
        { reply_markup: getCalendarKeyboard() }
      );
      
      // Don't clear session here - user might want to add to calendar
  } catch (error) {
    console.error('Error registering for event:', error);
    await ctx.reply(
      'Произошла ошибка при регистрации. Попробуйте позже.',
      { reply_markup: getBackToMenuKeyboard() }
    );
  }
}

export async function handleEventCalendar(ctx: Context, eventId: string) {
  try {
    const event = await sheetsService.getEventById(eventId);
    
    if (!event) {
      await ctx.reply('Мероприятие не найдено.', { reply_markup: getBackToMenuKeyboard() });
      return;
    }

    // Check if event has date and time
    if (!event.date || !event.time) {
      await ctx.reply(
        'У этого мероприятия не указаны дата и время. Добавление в календарь недоступно.',
        { reply_markup: getBackToMenuKeyboard() }
      );
      return;
    }

    try {
      // Generate calendar links
      const googleCalendarUrl = generateGoogleCalendarUrl(event);
      const icalContent = generateICal(event);

      // Save eventId to session for keyboard button handling
      const user = ctx.from;
      if (user) {
        updateSessionState(String(user.id), 'event_calendar', { eventId, googleCalendarUrl });
      }
      
      // Create inline keyboard with Google Calendar URL button (URL buttons only work in inline_keyboard)
      const inlineKeyboard = {
        inline_keyboard: [
          [{ text: '📅 Google Calendar', url: googleCalendarUrl }],
        ],
      };

      // Create reply keyboard for iCal download and navigation
      const replyKeyboard = {
        keyboard: [
          [{ text: '📥 Скачать iCal файл' }],
          [{ text: '🏠 Главное меню' }],
        ],
        resize_keyboard: true,
        one_time_keyboard: false,
      };

      await ctx.reply(
        `📅 Добавить мероприятие в календарь\n\n` +
        `Мероприятие: ${event.name}\n` +
        `Дата и время: ${event.date} ${event.time}\n\n` +
        `Нажмите на кнопку ниже, чтобы добавить в Google Calendar:`,
        { 
          reply_markup: inlineKeyboard,
        }
      );
      
      // Send separate message with reply keyboard for iCal and navigation
      await ctx.reply(
        'Или скачайте iCal файл:',
        { reply_markup: replyKeyboard }
      );
    } catch (error: any) {
      console.error('Error generating calendar:', error);
      await ctx.reply(
        `Ошибка при создании календарного события: ${error.message || 'Неизвестная ошибка'}`,
        { reply_markup: getBackToMenuKeyboard() }
      );
    }
  } catch (error) {
    console.error('Error handling calendar:', error);
    await ctx.reply('Произошла ошибка. Попробуйте позже.', { reply_markup: getBackToMenuKeyboard() });
  }
}

export async function handleEventICalDownload(ctx: Context, eventId: string) {
  try {
    const event = await sheetsService.getEventById(eventId);
    
    if (!event) {
      await ctx.reply('Мероприятие не найдено.', { reply_markup: getBackToMenuKeyboard() });
      return;
    }

    // Check if event has date and time
    if (!event.date || !event.time) {
      await ctx.reply(
        'У этого мероприятия не указаны дата и время. Добавление в календарь недоступно.',
        { reply_markup: getBackToMenuKeyboard() }
      );
      return;
    }

    try {
      const icalContent = generateICal(event);
      const filename = `${event.eventId}.ics`;

      // Send iCal file as document
      const icalBuffer = Buffer.from(icalContent, 'utf-8');
      const icalFile = new InputFile(icalBuffer, filename);
      
      await ctx.replyWithDocument(icalFile, {
        caption: `📅 Календарное событие: ${event.name}\n\n` +
          `Откройте этот файл на вашем устройстве, чтобы добавить событие в календарь.\n\n` +
          `На iOS: откройте файл и выберите "Добавить в Календарь"\n` +
          `На Android: откройте файл и выберите приложение календаря`,
        reply_markup: getBackToMenuKeyboard(),
      });
    } catch (error: any) {
      console.error('Error generating iCal:', error);
      await ctx.reply(
        `Ошибка при создании файла календаря: ${error.message || 'Неизвестная ошибка'}`,
        { reply_markup: getBackToMenuKeyboard() }
      );
    }
  } catch (error) {
    console.error('Error handling iCal download:', error);
    await ctx.reply('Произошла ошибка. Попробуйте позже.', { reply_markup: getBackToMenuKeyboard() });
  }
}

export async function handleMyRegistrations(ctx: Context) {
  try {
    const user = ctx.from;
    if (!user) return;

    // Get username or use ID as fallback
    const telegramIdentifier = user.username 
      ? `@${user.username}` 
      : user.id;
    const registrations = await sheetsService.getUserEventRegistrations(telegramIdentifier);
    
    if (registrations.length === 0) {
      await ctx.reply(
        'У вас нет активных регистраций на мероприятия.',
        { reply_markup: getEventsMenuKeyboard() }
      );
      return;
    }

    const events = await sheetsService.getEvents();
    const eventsMap = new Map(events.map(e => [e.eventId, e]));

    let message = '📋 Ваши регистрации на мероприятия:\n\n';
    
    registrations.forEach((reg, index) => {
      const event = eventsMap.get(reg.eventId);
      message += `${index + 1}. ${event?.name || reg.eventId}\n`;
      message += `   Дата: ${event?.date || ''} ${event?.time || ''}\n`;
      message += `   Статус: ${reg.status}\n\n`;
    });

    const registrationsList = registrations.map(reg => {
      const event = eventsMap.get(reg.eventId);
      return {
        eventId: reg.eventId,
        name: event?.name || reg.eventId,
      };
    });

    // Save registrations to session for cancellation and calendar buttons
    if (user) {
      updateSessionState(String(user.id), 'my_registrations', {
        registrations: registrationsList,
      });
    }

    await ctx.reply(message, {
      reply_markup: getMyRegistrationsKeyboard(registrationsList),
    });
  } catch (error) {
    console.error('Error handling my registrations:', error);
    await ctx.reply('Произошла ошибка. Попробуйте позже.', { reply_markup: getBackToMenuKeyboard() });
  }
}

export async function handleEventCancel(ctx: Context, eventId: string) {
  try {
    const user = ctx.from;
    if (!user) return;

    // Get username or use ID as fallback
    const telegramIdentifier = user.username 
      ? `@${user.username}` 
      : user.id;
    await sheetsService.cancelEventRegistration(telegramIdentifier, eventId);
    
    const event = await sheetsService.getEventById(eventId);
    
    await ctx.reply(
      `✅ Регистрация на мероприятие "${event?.name || eventId}" отменена.`,
      { reply_markup: getEventsMenuKeyboard() }
    );
  } catch (error) {
    console.error('Error cancelling event registration:', error);
    await ctx.reply('Произошла ошибка при отмене регистрации.', { reply_markup: getEventsMenuKeyboard() });
  }
}

