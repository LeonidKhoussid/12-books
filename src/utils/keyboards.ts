import { Keyboard } from 'grammy';

export function getMainMenuKeyboard() {
  return {
    keyboard: [
      [{ text: '📅 Записаться на мероприятие' }],
      [{ text: '📚 Запросить книгу' }],
      [{ text: '🪑 Забронировать стол' }],
      [{ text: '🔔 Подписаться на новинки' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getEventsMenuKeyboard() {
  return {
    keyboard: [
      [{ text: '📅 Выбрать мероприятие' }],
      [{ text: '📋 Мои записи' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getBooksMenuKeyboard() {
  return {
    keyboard: [
      [{ text: '📚 Запросить книгу' }],
      [{ text: '📚 Мои бронирования книг' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getReservationsMenuKeyboard() {
  return {
    keyboard: [
      [{ text: '🪑 Забронировать стол' }],
      [{ text: '📋 Мои бронирования столов' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getBackToMenuKeyboard() {
  return {
    keyboard: [[{ text: '🏠 Главное меню' }]],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getBackKeyboard() {
  return {
    keyboard: [[{ text: '◀️ Назад' }]],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getYesNoKeyboard() {
  return {
    keyboard: [
      [{ text: '✅ Да' }, { text: '❌ Нет' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getEventKeyboard(eventId: string) {
  const keyboard = new Keyboard();
  keyboard.text('✅ Записаться');
  keyboard.row();
  keyboard.text('◀️ Назад к списку');
  keyboard.row();
  keyboard.text('🏠 Главное меню');
  return keyboard.resized();
}

export function getEventsListKeyboard(events: Array<{ eventId: string; name: string }>) {
  const keyboard = new Keyboard();
  
  // Limit to 50 events to prevent too large keyboard
  const limitedEvents = events.slice(0, 50);
  
  limitedEvents.forEach((event, index) => {
    const shortName = event.name.length > 40 ? event.name.substring(0, 40) + '...' : event.name;
    keyboard.text(shortName);
    if (index % 2 === 1 || index === limitedEvents.length - 1) {
      keyboard.row();
    }
  });
  
  keyboard.text('🏠 Главное меню');
  
  return keyboard.resized();
}

export function getDateKeyboard(dates: string[]) {
  const keyboard = new Keyboard();
  
  dates.forEach((date, index) => {
    keyboard.text(date);
    if (index % 2 === 1 || index === dates.length - 1) {
      keyboard.row();
    }
  });
  
  keyboard.text('🏠 Главное меню');
  
  return keyboard.resized();
}

export function getTimeKeyboard() {
  return {
    keyboard: [
      [{ text: '15:00' }, { text: '17:00' }],
      [{ text: '19:00' }],
      [{ text: '◀️ Назад' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getAvailableTimeKeyboard(availableTimes: string[]) {
  const keyboard: string[][] = [];
  
  // Add available time slots in pairs (2 per row)
  for (let i = 0; i < availableTimes.length; i += 2) {
    const row = [availableTimes[i]];
    if (i + 1 < availableTimes.length) {
      row.push(availableTimes[i + 1]);
    }
    keyboard.push(row);
  }
  
  // Add navigation buttons
  keyboard.push(['◀️ Назад']);
  keyboard.push(['🏠 Главное меню']);
  
  return {
    keyboard: keyboard.map(row => row.map(text => ({ text }))),
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getPeopleCountKeyboard() {
  return {
    keyboard: [
      [{ text: '1' }, { text: '2' }, { text: '3' }, { text: '4' }],
      [{ text: '5' }, { text: '6' }, { text: '7' }, { text: '8' }],
      [{ text: '◀️ Назад' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getMyRegistrationsKeyboard(registrations: Array<{ eventId: string; name: string }>) {
  const keyboard = new Keyboard();
  
  registrations.forEach((reg) => {
    const shortName = reg.name.length > 35 ? reg.name.substring(0, 35) + '...' : reg.name;
    keyboard.text(`❌ Отменить: ${shortName}`).row();
  });
  
  keyboard.text('🏠 Главное меню');
  
  return keyboard.resized();
}

export function getMyReservationsKeyboard(reservations: Array<{ date: string; time: string }>) {
  const keyboard = new Keyboard();
  
  reservations.forEach((res) => {
    keyboard.text(`❌ Отменить: ${res.date} ${res.time}`).row();
  });
  
  keyboard.text('🏠 Главное меню');
  
  return keyboard.resized();
}

export function getSubscribeKeyboard() {
  return {
    keyboard: [
      [{ text: '✅ Подписаться' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getCalendarKeyboard() {
  return {
    keyboard: [
      [{ text: '📅 Добавить в календарь' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getMyBookReservationsKeyboard(reservations: Array<{ id: string; bookTitle: string }>) {
  const keyboard = new Keyboard();
  
  reservations.forEach((res) => {
    const shortTitle = res.bookTitle.length > 35 ? res.bookTitle.substring(0, 35) + '...' : res.bookTitle;
    keyboard.text(`❌ Отменить: ${shortTitle}`).row();
  });
  
  keyboard.text('🏠 Главное меню');
  
  return keyboard.resized();
}

export function getUseNameKeyboard(name: string) {
  return {
    keyboard: [
      [{ text: '✅ Использовать это имя' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}

export function getConfirmCancelKeyboard() {
  return {
    keyboard: [
      [{ text: '✅ Подтвердить отмену' }, { text: '❌ Отмена' }],
      [{ text: '🏠 Главное меню' }],
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
  };
}
