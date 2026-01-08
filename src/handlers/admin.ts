import { Context } from "grammy";
import { SheetsService } from "../services/sheets";
import { config } from "../config";
import { getBackToMenuKeyboard } from "../utils/keyboards";
import { parseTelegramId } from "../utils/validation";
import { getSession, updateSessionState, clearSession } from "../utils/session";

const sheetsService = new SheetsService();

export function isAdmin(userId: number): boolean {
  return config.adminIds.includes(userId);
}

export async function handleBroadcast(ctx: Context, message: string) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) {
    await ctx.reply("У вас нет прав для выполнения этой команды.");
    return;
  }

  if (!message || message.trim().length === 0) {
    await ctx.reply("Использование: /broadcast <сообщение>\n\nЭта команда отправляет сообщение всем пользователям, которые взаимодействовали с ботом. Для массовой рассылки используйте Telegram канал.");
    return;
  }

  // Validate message length (Telegram limit is 4096 characters)
  if (message.length > 4096) {
    await ctx.reply("Сообщение слишком длинное (максимум 4096 символов).");
    return;
  }

  await ctx.reply(
    "⚠️ Команда /broadcast больше не поддерживается.\n\n" +
    "Для массовой рассылки используйте Telegram канал. " +
    "Пользователи могут подписаться на канал через кнопку '🔔 Подписаться на новинки' в главном меню.",
    { reply_markup: getBackToMenuKeyboard() }
  );
}

// Event creation handlers
export async function handleCreateEvent(ctx: Context) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) {
    await ctx.reply("У вас нет прав для выполнения этой команды.");
    return;
  }

  const template = `📅 Создание нового мероприятия

Отправьте сообщение в следующем формате (скопируйте и заполните):

\`\`\`
ID: event-2024-01-15
Название: Название мероприятия
Описание: Описание мероприятия (можно оставить пустым)
Дата: 15.01.2024
Время: 18:00
Участников: 50 (или "неограниченно")
Постер: https://example.com/poster.jpg (или оставить пустым)
\`\`\`

Пример:
\`\`\`
ID: event-2024-01-15
Название: Встреча с автором
Описание: Презентация новой книги
Дата: 15.01.2024
Время: 18:00
Участников: 30
Постер: https://example.com/poster.jpg
\`\`\`

После заполнения отправьте сообщение, и мероприятие будет создано.`;

  await ctx.reply(template, {
    reply_markup: getBackToMenuKeyboard(),
    parse_mode: "Markdown",
  });

  updateSessionState(String(user.id), "admin_create_event_template", {});
}

export async function handleCreateEventTemplateInput(
  ctx: Context,
  template: string
) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) return;

  const session = getSession(String(user.id));
  if (session.state !== "admin_create_event_template") {
    await ctx.reply(
      "Пожалуйста, начните создание мероприятия заново командой /createevent.",
      {
        reply_markup: getBackToMenuKeyboard(),
      }
    );
    return;
  }

  // Parse template
  const lines = template
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  let eventId = "";
  let name = "";
  let description = "";
  let date = "";
  let time = "";
  let capacity: number | undefined;
  let posterUrl: string | undefined;

  for (const line of lines) {
    if (line.startsWith("ID:") || line.startsWith("id:")) {
      eventId = line.replace(/^ID:\s*/i, "").trim();
    } else if (line.startsWith("Название:") || line.startsWith("название:")) {
      name = line.replace(/^Название:\s*/i, "").trim();
    } else if (line.startsWith("Описание:") || line.startsWith("описание:")) {
      description = line.replace(/^Описание:\s*/i, "").trim();
    } else if (line.startsWith("Дата:") || line.startsWith("дата:")) {
      date = line.replace(/^Дата:\s*/i, "").trim();
    } else if (line.startsWith("Время:") || line.startsWith("время:")) {
      time = line.replace(/^Время:\s*/i, "").trim();
    } else if (
      line.startsWith("Участников:") ||
      line.startsWith("участников:")
    ) {
      const capacityStr = line
        .replace(/^Участников:\s*/i, "")
        .trim()
        .toLowerCase();
      if (
        capacityStr === "неограниченно" ||
        capacityStr === "-" ||
        capacityStr === ""
      ) {
        capacity = undefined;
      } else {
        const parsed = parseInt(capacityStr);
        if (!isNaN(parsed) && parsed > 0) {
          capacity = parsed;
        }
      }
    } else if (line.startsWith("Постер:") || line.startsWith("постер:")) {
      const poster = line.replace(/^Постер:\s*/i, "").trim();
      if (poster && poster !== "-" && poster.length > 0) {
        // Clean URL: remove brackets and other invalid characters
        posterUrl = poster.replace(/[\[\]]/g, "").trim();
      }
    }
  }

  // Validate required fields
  if (!eventId || eventId.length === 0) {
    await ctx.reply(
      "❌ Ошибка: ID мероприятия обязателен. Пожалуйста, заполните шаблон заново:",
      {
        reply_markup: getBackToMenuKeyboard(),
      }
    );
    await handleCreateEvent(ctx);
    return;
  }

  if (!name || name.length === 0) {
    await ctx.reply(
      "❌ Ошибка: Название мероприятия обязательно. Пожалуйста, заполните шаблон заново:",
      {
        reply_markup: getBackToMenuKeyboard(),
      }
    );
    await handleCreateEvent(ctx);
    return;
  }

  // Validate date format
  if (date && !/^\d{2}\.\d{2}\.\d{4}$/.test(date)) {
    await ctx.reply(
      "❌ Ошибка: Неверный формат даты. Используйте формат ДД.ММ.ГГГГ (например: 15.01.2024)",
      {
        reply_markup: getBackToMenuKeyboard(),
      }
    );
    return;
  }

  // Validate time format
  if (time && !/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/.test(time)) {
    await ctx.reply(
      "❌ Ошибка: Неверный формат времени. Используйте формат ЧЧ:ММ (например: 18:00)",
      {
        reply_markup: getBackToMenuKeyboard(),
      }
    );
    return;
  }

  // Validate and clean poster URL if provided
  if (posterUrl) {
    const cleanUrl = posterUrl.replace(/[\[\]]/g, "").trim();
    const urlPattern = /^https?:\/\/.+\.(jpg|jpeg|png|gif|webp)(\?.*)?$/i;
    if (!urlPattern.test(cleanUrl)) {
      // Warn but don't block - event will be created without poster
      console.warn(
        `Invalid poster URL format: ${posterUrl}, cleaned to: ${cleanUrl}`
      );
      posterUrl = undefined; // Clear invalid URL
    } else {
      posterUrl = cleanUrl; // Use cleaned URL
    }
  }

  // Check if event already exists
  try {
    const existingEvent = await sheetsService.getEventById(eventId.trim());
    if (existingEvent) {
      await ctx.reply(
        `❌ Ошибка: Мероприятие с ID "${eventId}" уже существует. Используйте другой ID.`,
        { reply_markup: getBackToMenuKeyboard() }
      );
      clearSession(String(user.id));
      return;
    }
  } catch (error) {
    // Event doesn't exist, continue
  }

  try {
    await sheetsService.createEvent({
      eventId: eventId.trim(),
      name: name.trim(),
      description: description || "",
      date: date || "",
      time: time || "",
      capacity,
      posterUrl: posterUrl || undefined,
      status: "open",
    });

    await ctx.reply(
      `✅ Мероприятие успешно создано!\n\n` +
        `ID: ${eventId}\n` +
        `Название: ${name}\n` +
        `Описание: ${description || "Не указано"}\n` +
        `Дата: ${date || "Не указана"}\n` +
        `Время: ${time || "Не указано"}\n` +
        `Максимум участников: ${capacity ? capacity : "Неограниченно"}\n` +
        `Постер: ${posterUrl || "Не указан"}`,
      { reply_markup: getBackToMenuKeyboard() }
    );

    clearSession(String(user.id));
  } catch (error: any) {
    console.error("Error creating event:", error);
    await ctx.reply(
      `❌ Произошла ошибка при создании мероприятия: ${
        error.message || "Неизвестная ошибка"
      }`,
      { reply_markup: getBackToMenuKeyboard() }
    );
    clearSession(String(user.id));
  }
}

// Legacy step-by-step handlers (kept for backward compatibility, but not used)
export async function handleCreateEventIdInput(ctx: Context, eventId: string) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) return;

  const session = getSession(String(user.id));
  if (session.state !== "admin_create_event_id") {
    await ctx.reply("Пожалуйста, начните создание мероприятия заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  if (!eventId || eventId.trim().length === 0) {
    await ctx.reply("ID мероприятия не может быть пустым. Попробуйте еще раз:");
    return;
  }

  // Check if event already exists
  try {
    const existingEvent = await sheetsService.getEventById(eventId.trim());
    if (existingEvent) {
      await ctx.reply(
        `Мероприятие с ID "${eventId}" уже существует. Используйте другой ID:`,
        { reply_markup: getBackToMenuKeyboard() }
      );
      return;
    }
  } catch (error) {
    // Event doesn't exist, continue
  }

  updateSessionState(String(user.id), "admin_create_event_name", {
    eventId: eventId.trim(),
  });

  await ctx.reply("Введите название мероприятия:");
}

export async function handleCreateEventNameInput(ctx: Context, name: string) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) return;

  const session = getSession(String(user.id));
  if (session.state !== "admin_create_event_name") {
    await ctx.reply("Пожалуйста, начните создание мероприятия заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  if (!name || name.trim().length === 0) {
    await ctx.reply(
      "Название мероприятия не может быть пустым. Попробуйте еще раз:"
    );
    return;
  }

  updateSessionState(String(user.id), "admin_create_event_description", {
    name: name.trim(),
  });

  await ctx.reply(
    'Введите описание мероприятия (можно оставить пустым, отправив "-"):'
  );
}

export async function handleCreateEventDescriptionInput(
  ctx: Context,
  description: string
) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) return;

  const session = getSession(String(user.id));
  if (session.state !== "admin_create_event_description") {
    await ctx.reply("Пожалуйста, начните создание мероприятия заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  updateSessionState(String(user.id), "admin_create_event_date", {
    description: description === "-" ? "" : description.trim(),
  });

  await ctx.reply(
    "Введите дату мероприятия (формат: ДД.ММ.ГГГГ, например: 15.01.2024):"
  );
}

export async function handleCreateEventDateInput(ctx: Context, date: string) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) return;

  const session = getSession(String(user.id));
  if (session.state !== "admin_create_event_date") {
    await ctx.reply("Пожалуйста, начните создание мероприятия заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  updateSessionState(String(user.id), "admin_create_event_time", {
    date: date.trim(),
  });

  await ctx.reply(
    "Введите время мероприятия (формат: ЧЧ:ММ, например: 18:00):"
  );
}

export async function handleCreateEventTimeInput(ctx: Context, time: string) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) return;

  const session = getSession(String(user.id));
  if (session.state !== "admin_create_event_time") {
    await ctx.reply("Пожалуйста, начните создание мероприятия заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  // Validate time format
  const timeRegex = /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/;
  if (!timeRegex.test(time.trim())) {
    await ctx.reply(
      "Неверный формат времени. Используйте формат ЧЧ:ММ (например: 18:00):"
    );
    return;
  }

  updateSessionState(String(user.id), "admin_create_event_capacity", {
    time: time.trim(),
  });

  await ctx.reply(
    'Введите максимальное количество участников (или отправьте "-" для неограниченного):'
  );
}

export async function handleCreateEventCapacityInput(
  ctx: Context,
  capacityStr: string
) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) return;

  const session = getSession(String(user.id));
  if (session.state !== "admin_create_event_capacity") {
    await ctx.reply("Пожалуйста, начните создание мероприятия заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  let capacity: number | undefined;
  if (capacityStr.trim() !== "-") {
    const parsed = parseInt(capacityStr.trim());
    if (isNaN(parsed) || parsed <= 0) {
      await ctx.reply(
        'Неверное значение. Введите число больше 0 или "-" для неограниченного:'
      );
      return;
    }
    capacity = parsed;
  }

  updateSessionState(String(user.id), "admin_create_event_poster", {
    capacity,
  });

  await ctx.reply(
    'Введите URL постера мероприятия (или отправьте "-" чтобы пропустить):'
  );
}

export async function handleCreateEventPosterInput(
  ctx: Context,
  posterUrl: string
) {
  const user = ctx.from;
  if (!user || !isAdmin(user.id)) return;

  const session = getSession(String(user.id));
  if (session.state !== "admin_create_event_poster") {
    await ctx.reply("Пожалуйста, начните создание мероприятия заново.", {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  const { eventId, name, description, date, time, capacity } = session.data;

  try {
    await sheetsService.createEvent({
      eventId,
      name,
      description: description || "",
      date: date || "",
      time: time || "",
      capacity,
      posterUrl: posterUrl === "-" ? undefined : posterUrl.trim() || undefined,
      status: "open",
    });

    await ctx.reply(
      `✅ Мероприятие успешно создано!\n\n` +
        `ID: ${eventId}\n` +
        `Название: ${name}\n` +
        `Описание: ${description || "Не указано"}\n` +
        `Дата: ${date || "Не указана"}\n` +
        `Время: ${time || "Не указано"}\n` +
        `Максимум участников: ${capacity ? capacity : "Неограниченно"}\n` +
        `Постер: ${
          posterUrl === "-" ? "Не указан" : posterUrl.trim() || "Не указан"
        }`,
      { reply_markup: getBackToMenuKeyboard() }
    );

    clearSession(String(user.id));
  } catch (error: any) {
    console.error("Error creating event:", error);
    await ctx.reply(
      `Произошла ошибка при создании мероприятия: ${
        error.message || "Неизвестная ошибка"
      }`,
      { reply_markup: getBackToMenuKeyboard() }
    );
    clearSession(String(user.id));
  }
}
