import { Context } from "grammy";
import { SheetsService } from "../services/sheets";
import { getSession, updateSessionState, clearSession } from "../utils/session";
import {
  validateName,
  validatePhone,
  formatPhone,
  validatePeopleCount,
  formatDate,
  parseDate,
  isWeekday,
  isValidReservationTime,
  getAvailableTimeSlots,
} from "../utils/validation";
import {
  getDateKeyboard,
  getTimeKeyboard,
  getAvailableTimeKeyboard,
  getPeopleCountKeyboard,
  getBackToMenuKeyboard,
  getMyReservationsKeyboard,
  getConfirmCancelKeyboard,
  getReservationsMenuKeyboard,
} from "../utils/keyboards";
import { config } from "../config";

const sheetsService = new SheetsService();

export async function handleReservationMenu(ctx: Context) {
  const user = ctx.from;
  if (user) {
    clearSession(String(user.id));
    updateSessionState(String(user.id), "reservation_menu", {});
  }

  await ctx.reply(
    "Хотите собраться своим клубом — книжным, киношным или просто чайным? В нашем книжном можно забронировать стол для встреч.",
    { reply_markup: getReservationsMenuKeyboard() }
  );
}

export async function handleReservationDateMenu(ctx: Context) {
  const user = ctx.from;
  if (user) {
    clearSession(String(user.id));
  }

  const rules =
    `Хотите собраться своим клубом — книжным, киношным или просто чайным? В нашем книжном можно забронировать стол для встреч.\n\n` +
    `Условия простые: 2 часа за столом, а каждый участник берёт себе чашку кофе или чая и что-то вкусное из выпечки.\n\n` +
    `Бронируем столы с понедельника по четверг, в удобное время — 15:00, 17:00 или 19:00.\n\n` +
    `Выберите дату:`;

  const dates: string[] = [];
  const today = new Date();
  const currentTime = new Date();

  for (let i = 0; i < config.reservationLookaheadDays; i++) {
    const date = new Date(today);
    date.setDate(today.getDate() + i);

    if (!isWeekday(date)) {
      continue;
    }

    const dateStr = formatDate(date);

    // Check if this date has any available slots
    try {
      const reservations = await sheetsService.getReservations(dateStr);
      const bookedTimes = new Set(reservations.map((r) => r.time));
      const availableTimes = getAvailableTimeSlots(
        date,
        bookedTimes,
        currentTime
      );

      // Only add date if it has at least one available slot
      if (availableTimes.length > 0) {
        dates.push(dateStr);
      }
    } catch (error) {
      console.error(`Error checking availability for ${dateStr}:`, error);
      // If there's an error, include the date anyway to avoid blocking users
      dates.push(dateStr);
    }
  }

  if (dates.length === 0) {
    await ctx.reply(
      "К сожалению, нет доступных дат для бронирования в ближайшие дни.",
      { reply_markup: getReservationsMenuKeyboard() }
    );
    return;
  }

  // Save dates to session for text matching
  if (user) {
    updateSessionState(String(user.id), "reservation_date", { dates });
  }

  await ctx.reply(rules, { reply_markup: getDateKeyboard(dates) });
}

export async function handleReservationDateSelect(
  ctx: Context,
  dateStr: string
) {
  try {
    const user = ctx.from;
    if (!user) return;

    const date = parseDate(dateStr);
    if (!date || !isWeekday(date)) {
      await ctx.reply("Неверная дата. Пожалуйста, выберите дату из списка.", {
        reply_markup: getBackToMenuKeyboard(),
      });
      return;
    }

    // Get existing reservations for this date
    const reservations = await sheetsService.getReservations(dateStr);
    const bookedTimes = new Set(reservations.map((r) => r.time));

    // Filter available times based on current time (for today's date)
    const currentTime = new Date();
    const availableTimes = getAvailableTimeSlots(
      date,
      bookedTimes,
      currentTime
    );

    if (availableTimes.length === 0) {
      await ctx.reply(
        `На ${dateStr} все временные слоты заняты или уже прошли. Выберите другую дату.`,
        { reply_markup: getBackToMenuKeyboard() }
      );
      return;
    }

    // Save date to session for time selection
    updateSessionState(String(user.id), "reservation_time", { date: dateStr });

    await ctx.reply(
      `Выберите время для ${dateStr}:\n\n` +
        `Доступные слоты: ${availableTimes.join(", ")}`,
      { reply_markup: getAvailableTimeKeyboard(availableTimes) }
    );
  } catch (error) {
    console.error("Error handling reservation date select:", error);
    await ctx.reply("Произошла ошибка. Попробуйте позже.", {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}

export async function handleReservationTimeSelect(
  ctx: Context,
  dateStr: string,
  time: string
) {
  try {
    if (!isValidReservationTime(time)) {
      await ctx.reply("Неверное время. Пожалуйста, выберите время из списка.", {
        reply_markup: getBackToMenuKeyboard(),
      });
      return;
    }

    // Parse date first
    const date = parseDate(dateStr);
    if (!date) {
      await ctx.reply("Ошибка при обработке даты.", {
        reply_markup: getBackToMenuKeyboard(),
      });
      return;
    }

    // Check if slot is already taken
    const reservations = await sheetsService.getReservations(dateStr, time);
    if (reservations.length > 0) {
      // Get available times to show user
      const allReservations = await sheetsService.getReservations(dateStr);
      const bookedTimes = new Set(allReservations.map((r) => r.time));
      const currentTime = new Date();
      const availableTimes = getAvailableTimeSlots(
        date,
        bookedTimes,
        currentTime
      );

      if (availableTimes.length === 0) {
        await ctx.reply(
          `Этот временной слот уже занят. На ${dateStr} все слоты заняты или уже прошли. Выберите другую дату.`,
          { reply_markup: getBackToMenuKeyboard() }
        );
      } else {
        await ctx.reply(
          `Этот временной слот уже занят. Доступные слоты: ${availableTimes.join(
            ", "
          )}`,
          { reply_markup: getAvailableTimeKeyboard(availableTimes) }
        );
      }
      return;
    }

    // Also check if the time slot has already passed (for today's date)
    const currentTime = new Date();
    const [hours, minutes] = time.split(":").map(Number);
    const slotTime = new Date(date);
    slotTime.setHours(hours, minutes, 0, 0);

    // Check if it's today and the slot has passed
    const today = new Date(currentTime);
    today.setHours(0, 0, 0, 0);
    const checkDate = new Date(date);
    checkDate.setHours(0, 0, 0, 0);

    if (today.getTime() === checkDate.getTime() && currentTime >= slotTime) {
      const allReservations = await sheetsService.getReservations(dateStr);
      const bookedTimes = new Set(allReservations.map((r) => r.time));
      const availableTimes = getAvailableTimeSlots(
        date,
        bookedTimes,
        currentTime
      );

      if (availableTimes.length === 0) {
        await ctx.reply(
          `Этот временной слот уже прошел. На ${dateStr} все доступные слоты заняты или уже прошли. Выберите другую дату.`,
          { reply_markup: getBackToMenuKeyboard() }
        );
      } else {
        await ctx.reply(
          `Этот временной слот уже прошел. Доступные слоты: ${availableTimes.join(
            ", "
          )}`,
          { reply_markup: getAvailableTimeKeyboard(availableTimes) }
        );
      }
      return;
    }

    const user = ctx.from;
    if (!user) return;

    updateSessionState(String(user.id), "reservation_people", {
      date: dateStr,
      time,
    });

    await ctx.reply(`Выберите количество человек (1-8):`, {
      reply_markup: getPeopleCountKeyboard(),
    });
  } catch (error) {
    console.error("Error handling reservation time select:", error);
    await ctx.reply("Произошла ошибка. Попробуйте позже.", {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}

export async function handleReservationPeopleSelect(
  ctx: Context,
  dateStr: string,
  time: string,
  peopleCount: number
) {
  const user = ctx.from;
  if (!user) return;

  if (!validatePeopleCount(peopleCount)) {
    await ctx.reply("Количество человек должно быть от 1 до 8.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  updateSessionState(String(user.id), "reservation_name", {
    date: dateStr,
    time,
    people: peopleCount,
  });

  await ctx.reply(`Введите ваше имя и фамилию (например: Иван Иванов):`, {
    reply_markup: getBackToMenuKeyboard(),
  });
}

export async function handleReservationUseName(ctx: Context, name: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  if (session.state !== "reservation_name") {
    await ctx.reply("Пожалуйста, начните бронирование заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  // Validate that name contains both first and last name
  const trimmedName = name.trim();
  const words = trimmedName.split(/\s+/).filter((word) => word.length > 0);

  if (words.length < 2) {
    await ctx.reply(
      "Предзаполненное имя не содержит фамилию. Пожалуйста, введите имя и фамилию:",
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  // Split name into first and last name
  const firstName = words[0];
  const lastName = words.slice(1).join(" ");

  updateSessionState(String(user.id), "reservation_phone", {
    name: trimmedName,
    firstName,
    lastName,
  });

  await ctx.reply(
    "Отлично! Теперь введите номер телефона в формате:\n+7(000)000-00-00",
    { reply_markup: getBackToMenuKeyboard() }
  );
}

export async function handleReservationNameInput(ctx: Context, name: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  if (session.state !== "reservation_name") {
    await ctx.reply("Пожалуйста, начните бронирование заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  // Reject button text if someone types it
  if (name.trim() === "✅ Использовать это имя") {
    await ctx.reply(
      "Пожалуйста, введите ваше имя и фамилию (например: Иван Иванов):",
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  // Validate that name contains both first and last name
  const trimmedName = name.trim();
  const words = trimmedName.split(/\s+/).filter((word) => word.length > 0);

  if (words.length < 2) {
    await ctx.reply(
      "Пожалуйста, введите ваше имя и фамилию (например: Иван Иванов):",
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  if (!validateName(trimmedName)) {
    await ctx.reply(
      "Имя должно содержать от 2 до 100 символов. Попробуйте еще раз:",
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  // Split name into first and last name
  const firstName = words[0];
  const lastName = words.slice(1).join(" ");

  updateSessionState(String(user.id), "reservation_phone", {
    name: trimmedName,
    firstName,
    lastName,
  });

  await ctx.reply(
    "Отлично! Теперь введите номер телефона в формате:\n+7(000)000-00-00",
    { reply_markup: getBackToMenuKeyboard() }
  );
}

export async function handleReservationPhoneInput(ctx: Context, phone: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  if (session.state !== "reservation_phone") {
    await ctx.reply("Пожалуйста, начните бронирование заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  const formattedPhone = formatPhone(phone);
  if (!formattedPhone || !validatePhone(formattedPhone)) {
    await ctx.reply(
      "Неверный формат телефона. Пожалуйста, введите в формате:\n+7(000)000-00-00\n\nИли просто цифры (10 или 11 цифр).",
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  if (
    !session.data?.date ||
    !session.data?.time ||
    !session.data?.people ||
    !session.data?.name
  ) {
    await ctx.reply(
      "Сессия истекла. Пожалуйста, начните бронирование заново.",
      {
        reply_markup: getBackToMenuKeyboard(),
      }
    );
    clearSession(String(user.id));
    return;
  }

  const { date, time, people, name, firstName, lastName } = session.data;

  // Check for duplicate reservation before creating
  // Get username or use ID as fallback
  const telegramIdentifier = user.username ? `@${user.username}` : user.id;
  const existingReservations = await sheetsService.getUserReservations(
    typeof telegramIdentifier === "number"
      ? String(telegramIdentifier)
      : telegramIdentifier
  );
  if (
    existingReservations.some(
      (r) => r.date === date && r.time === time && r.status === "Active"
    )
  ) {
    await ctx.reply("У вас уже есть активное бронирование на это время.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    clearSession(String(user.id));
    return;
  }

  // Double-check slot availability right before creating (race condition protection)
  const reservations = await sheetsService.getReservations(date, time);
  if (reservations.length > 0) {
    await ctx.reply(`Этот временной слот уже занят. Выберите другое время.`, {
      reply_markup: getBackToMenuKeyboard(),
    });
    clearSession(String(user.id));
    return;
  }

  try {
    // Use username or ID as fallback
    const telegramIdForSave = user.username
      ? `@${user.username}`
      : String(user.id);

    await sheetsService.createReservation({
      telegramId: telegramIdForSave,
      name: name || `${firstName || ""} ${lastName || ""}`.trim(),
      phone: formattedPhone,
      date,
      time,
      people,
      status: "Active",
    });

    await ctx.reply(
      `✅ Стол успешно забронирован!\n\n` +
        `Дата: ${date}\n` +
        `Время: ${time}\n` +
        `Количество человек: ${people}\n` +
        `Ваше имя: ${name}\n` +
        `Телефон: ${formattedPhone}\n\n` +
        `Мы напомним вам за 24 часа до бронирования.`,
      { reply_markup: getBackToMenuKeyboard() }
    );

    clearSession(String(user.id));
  } catch (error) {
    console.error("Error creating reservation:", error);
    await ctx.reply("Произошла ошибка при бронировании. Попробуйте позже.", {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}

export async function handleMyReservations(ctx: Context) {
  try {
    const user = ctx.from;
    if (!user) return;

    // Get username or use ID as fallback
    const reservationTelegramId = user.username ? `@${user.username}` : user.id;
    const reservations = await sheetsService.getUserReservations(
      reservationTelegramId
    );

    if (reservations.length === 0) {
      await ctx.reply("У вас нет активных бронирований.", {
        reply_markup: getBackToMenuKeyboard(),
      });
      return;
    }

    let message = "📋 Ваши бронирования:\n\n";

    reservations.forEach((res, index) => {
      message += `${index + 1}. Дата: ${res.date} ${res.time}\n`;
      message += `   Количество человек: ${res.people}\n`;
      message += `   Статус: ${res.status}\n\n`;
    });

    const reservationsList = reservations.map((res) => ({
      date: res.date,
      time: res.time,
    }));

    await ctx.reply(message, {
      reply_markup: getMyReservationsKeyboard(reservationsList),
    });
  } catch (error) {
    console.error("Error handling my reservations:", error);
    await ctx.reply("Произошла ошибка. Попробуйте позже.", {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}

export async function handleReservationCancel(
  ctx: Context,
  date: string,
  time: string
) {
  try {
    const user = ctx.from;
    if (!user) return;

    // Check if reservation exists and belongs to user
    // Get username or use ID as fallback
    const cancelTelegramId = user.username ? `@${user.username}` : user.id;
    const userReservations = await sheetsService.getUserReservations(
      cancelTelegramId
    );
    const reservation = userReservations.find(
      (r) => r.date === date && r.time === time && r.status === "Active"
    );

    if (!reservation) {
      await ctx.reply("Бронирование не найдено или уже отменено.", {
        reply_markup: getBackToMenuKeyboard(),
      });
      return;
    }

    // Store cancellation request in session for confirmation
    const session = getSession(String(user.id));
    if (
      session.state === "idle" ||
      session.data?.cancelDate !== date ||
      session.data?.cancelTime !== time
    ) {
      // First time - ask for confirmation
      updateSessionState(String(user.id), "reservation_cancel_confirm", {
        cancelDate: date,
        cancelTime: time,
      });

      await ctx.reply(
        `⚠️ Вы уверены, что хотите отменить бронирование?\n\n` +
          `Дата: ${date}\n` +
          `Время: ${time}\n` +
          `Количество человек: ${reservation.people}\n\n` +
          `Нажмите "Подтвердить отмену" для подтверждения.`,
        { reply_markup: getConfirmCancelKeyboard() }
      );
      return;
    }

    // Confirmed - proceed with cancellation
    // Use the telegramIdentifier already defined above
    await sheetsService.cancelReservation(cancelTelegramId, date, time);

    await ctx.reply(`✅ Бронирование на ${date} ${time} отменено.`, {
      reply_markup: getBackToMenuKeyboard(),
    });

    clearSession(String(user.id));
  } catch (error) {
    console.error("Error cancelling reservation:", error);
    await ctx.reply("Произошла ошибка при отмене бронирования.", {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}
