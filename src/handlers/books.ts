import { Context, InlineKeyboard, Keyboard } from 'grammy';
import { SheetsService } from '../services/sheets';
import { getSession, updateSessionState, clearSession } from '../utils/session';
import { validateName, validatePhone, formatPhone } from '../utils/validation';
import { getBackToMenuKeyboard, getMyBookReservationsKeyboard, getBooksMenuKeyboard } from '../utils/keyboards';
import { Book } from '../types';

const sheetsService = new SheetsService();

export async function handleBookRequestMenu(ctx: Context) {
  console.log('handleBookRequestMenu called');
  try {
    const user = ctx.from;
    if (user) {
      clearSession(String(user.id));
      updateSessionState(String(user.id), 'books_menu', {});
    }
    
    console.log('Sending reply message...');
    await ctx.reply(
      '📚 Книги\n\nВыберите действие:',
      { reply_markup: getBooksMenuKeyboard() }
    );
    console.log('Reply message sent successfully');
  } catch (error) {
    console.error('Error in handleBookRequestMenu:', error);
    try {
      await ctx.reply('Произошла ошибка. Попробуйте позже.');
    } catch (e) {
      console.error('Failed to send error message:', e);
    }
  }
}

export async function handleBookRequest(ctx: Context) {
  console.log('handleBookRequest called');
  await ctx.reply(
    '📚 Запрос книги\n\n' +
    'Пожалуйста, отправьте название книги, автора и издательство (если известно).\n\n' +
    'Например: "Война и мир, Толстой, Эксмо"',
    { reply_markup: getBackToMenuKeyboard() }
  );

  const user = ctx.from;
  if (user) {
    console.log(`Setting session state to book_request_query for user ${user.id}`);
    updateSessionState(String(user.id), 'book_request_query', {});
  } else {
    console.error('No user found in handleBookRequest');
  }
}

export async function handleBookQueryInput(ctx: Context, query: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  if (session.state !== 'book_request_query') {
    await ctx.reply('Пожалуйста, начните запрос заново.', { reply_markup: getBackToMenuKeyboard() });
    return;
  }

  // Validate query length
  if (query.length > 500) {
    await ctx.reply(
      'Запрос слишком длинный (максимум 500 символов). Пожалуйста, сократите запрос.',
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  try {
    // Search in inventory
    const books = await sheetsService.searchBooks(query);

    console.log(`Search query: "${query}", Found ${books.length} books total`);

    if (books.length > 0) {
      // Log availability info for debugging
      const availabilityCounts = books.reduce((acc, b) => {
        acc[b.availability] = (acc[b.availability] || 0) + 1;
        return acc;
      }, {} as Record<number, number>);
      console.log('Availability distribution:', availabilityCounts);
      
      // Filter books with availability > 0
      const availableBooks = books.filter(b => b.availability > 0);
      console.log(`Found ${availableBooks.length} books with availability > 0`);

      if (availableBooks.length > 0) {
        // Limit to first 10 books to avoid too many buttons
        const booksToShow = availableBooks.slice(0, 10);
        
        // Save books in session for later reference (use index instead of full JSON)
        updateSessionState(String(user.id), 'book_search_results', {
          books: booksToShow,
          queryText: query,
        });
        
        if (booksToShow.length === 1) {
          // Single book - show details and reservation option
          const book = booksToShow[0];
          let message = '✅ Книга найдена в наличии!\n\n';
          message += `📖 ${book.title}\n`;
          message += `✍️ Автор: ${book.author}\n`;
          if (book.publisher) {
            message += `🏢 Издательство: ${book.publisher}\n`;
          }
          if (book.price) {
            message += `💰 Цена: ${book.price} ₽\n`;
          }
          if (book.category) {
            message += `📚 Категория: ${book.category}\n`;
          }
          message += `📦 В наличии: ${book.availability} шт.\n\n`;
          message += '📍 Вы можете забрать книгу по адресу: Ленина 10\n\n';
          message += 'Нажмите кнопку ниже, чтобы забронировать:';

          const keyboard = new Keyboard()
            .text('📚 Забронировать эту книгу')
            .row()
            .text('◀️ Главное меню')
            .resized();

          if (book.imageUrl) {
            await ctx.replyWithPhoto(book.imageUrl, {
              caption: message,
              reply_markup: keyboard,
            });
          } else {
            await ctx.reply(message, { reply_markup: keyboard });
          }

          updateSessionState(String(user.id), 'book_select_single', {
            selectedIndex: 0,
            books: booksToShow,
          });
          return;
        } else {
          // Multiple books - show list with selection
          let message = `✅ Найдено ${booksToShow.length} книг в наличии:\n\n`;
          
          booksToShow.forEach((book, index) => {
            message += `${index + 1}. ${book.title}\n`;
            message += `   Автор: ${book.author}\n`;
            if (book.price) {
              message += `   Цена: ${book.price} ₽\n`;
            }
            message += `   В наличии: ${book.availability} шт.\n\n`;
          });

          if (availableBooks.length > 10) {
            message += `\n(Показано 10 из ${availableBooks.length} результатов)`;
          }

          message += '\n📍 Вы можете забрать книгу по адресу: Ленина 10\n\n';
          message += 'Выберите номер книги для бронирования:';

          const keyboard = new Keyboard();
          // Add buttons for each book (1-9, then 0 for 10th)
          for (let i = 0; i < Math.min(booksToShow.length, 10); i++) {
            const buttonText = i === 9 ? '0' : String(i + 1);
            keyboard.text(buttonText);
            if ((i + 1) % 3 === 0 && i < booksToShow.length - 1) {
              keyboard.row();
            }
          }
          keyboard.row().text('◀️ Главное меню').resized();

          await ctx.reply(message, { reply_markup: keyboard });
          updateSessionState(String(user.id), 'book_select_multiple', {
            books: booksToShow,
          });
          return;
        }
      }
    }

    // Book not found or not available
    let message = 'К сожалению, эта книга сейчас отсутствует в наличии.';
    
    if (books.length > 0) {
      // Books were found but none available
      const totalFound = books.length;
      const withAvailability = books.filter(b => b.availability > 0).length;
      message += `\n\nНайдено книг по запросу: ${totalFound}`;
      if (withAvailability === 0) {
        message += '\nВсе найденные книги сейчас отсутствуют в наличии.';
      }
    } else {
      message += '\n\nКниги по вашему запросу не найдены.';
    }
    
    message += '\n\nМы можем связаться с вами, когда книга появится. Для этого нам нужна ваша информация.';
    
    await ctx.reply(message, { reply_markup: getBackToMenuKeyboard() });

    updateSessionState(String(user.id), 'book_request_name', {
      queryText: query,
    });

    await ctx.reply('Введите ваше имя:', { reply_markup: getBackToMenuKeyboard() });
  } catch (error) {
    console.error('Error handling book query:', error);
    await ctx.reply('Произошла ошибка при поиске книги. Попробуйте позже.', {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}

export async function handleBookRequestNameInput(ctx: Context, name: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  if (session.state !== 'book_request_name') {
    await ctx.reply('Пожалуйста, начните запрос заново.', { reply_markup: getBackToMenuKeyboard() });
    return;
  }

  if (!validateName(name)) {
    await ctx.reply(
      'Имя должно содержать от 2 до 100 символов. Попробуйте еще раз:',
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  updateSessionState(String(user.id), 'book_request_phone', {
    name,
  });

  await ctx.reply(
    'Отлично! Теперь введите номер телефона в формате:\n+7(000)000-00-00',
    { reply_markup: getBackToMenuKeyboard() }
  );
}

export async function handleBookRequestPhoneInput(ctx: Context, phone: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  if (session.state !== 'book_request_phone') {
    await ctx.reply('Пожалуйста, начните запрос заново.', { reply_markup: getBackToMenuKeyboard() });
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

  if (!session.data?.name || !session.data?.queryText) {
    await ctx.reply('Сессия истекла. Пожалуйста, начните запрос заново.', {
      reply_markup: getBackToMenuKeyboard(),
    });
    clearSession(String(user.id));
    return;
  }

  const name = session.data.name;
  const queryText = session.data.queryText;

  try {
    await sheetsService.createBookRequest({
      telegramId: String(user.id),
      name,
      phone: formattedPhone,
      queryText,
      status: 'New',
    });

    await ctx.reply(
      `✅ Ваш запрос принят!\n\n` +
      `Мы свяжемся с вами, когда книга "${queryText}" появится в наличии.\n\n` +
      `Ваше имя: ${name}\n` +
      `Телефон: ${formattedPhone}`,
      { reply_markup: getBackToMenuKeyboard() }
    );

    clearSession(String(user.id));
  } catch (error) {
    console.error('Error creating book request:', error);
    await ctx.reply(
      'Произошла ошибка при создании запроса. Попробуйте позже.',
      { reply_markup: getBackToMenuKeyboard() }
    );
  }
}

// Book reservation handlers - handle selection from keyboard
export async function handleBookSelectFromKeyboard(ctx: Context, selection: string) {
  try {
    const user = ctx.from;
    if (!user) return;

    const session = getSession(String(user.id));
    let books: Book[] = [];
    let selectedIndex = -1;

    if (session.state === 'book_select_multiple') {
      books = session.data?.books || [];
      // Parse selection: "1" -> 0, "2" -> 1, ..., "0" -> 9
      const num = selection === '0' ? 9 : parseInt(selection) - 1;
      if (isNaN(num) || num < 0 || num >= books.length) {
        await ctx.reply('Неверный выбор. Пожалуйста, выберите номер из списка.', {
          reply_markup: getBackToMenuKeyboard(),
        });
        return;
      }
      selectedIndex = num;
    } else {
      await ctx.reply('Сессия истекла. Пожалуйста, начните поиск заново.', {
        reply_markup: getBackToMenuKeyboard(),
      });
      clearSession(String(user.id));
      return;
    }

    if (selectedIndex < 0 || selectedIndex >= books.length) {
      await ctx.reply('Книга не найдена. Пожалуйста, начните поиск заново.', {
        reply_markup: getBackToMenuKeyboard(),
      });
      clearSession(String(user.id));
      return;
    }

    const book = books[selectedIndex];
    
    let message = `📖 ${book.title}\n\n`;
    message += `✍️ Автор: ${book.author}\n`;
    if (book.publisher) {
      message += `🏢 Издательство: ${book.publisher}\n`;
    }
    if (book.price) {
      message += `💰 Цена: ${book.price} ₽\n`;
    }
    if (book.category) {
      message += `📚 Категория: ${book.category}\n`;
    }
    message += `📦 В наличии: ${book.availability} шт.\n\n`;
    message += '📍 Вы можете забрать книгу по адресу: Ленина 10\n\n';
    message += 'Нажмите кнопку ниже, чтобы забронировать:';

    const keyboard = new Keyboard()
      .text('📚 Забронировать эту книгу')
      .row()
      .text('◀️ Назад к поиску')
      .row()
      .text('🏠 Главное меню')
      .resized();

    if (book.imageUrl) {
      await ctx.replyWithPhoto(book.imageUrl, {
        caption: message,
        reply_markup: keyboard,
      });
    } else {
      await ctx.reply(message, { reply_markup: keyboard });
    }

    updateSessionState(String(user.id), 'book_reserve_selected', {
      selectedIndex,
      bookData: book,
    });
  } catch (error) {
    console.error('Error handling book select:', error);
    await ctx.reply('Произошла ошибка. Попробуйте еще раз.', {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}

export async function handleBookReserve(ctx: Context) {
  try {
    const user = ctx.from;
    if (!user) return;

    const session = getSession(String(user.id));
    let book: Book | null = null;

    // Check if we're coming from single book selection or multiple book selection
    if (session.state === 'book_select_single') {
      const books = session.data?.books || [];
      const selectedIndex = session.data?.selectedIndex || 0;
      book = books[selectedIndex] || null;
    } else if (session.state === 'book_reserve_selected') {
      book = session.data?.bookData || null;
    }

    if (!book) {
      await ctx.reply('Данные о книге не найдены. Пожалуйста, начните поиск заново.', {
        reply_markup: getBackToMenuKeyboard(),
      });
      clearSession(String(user.id));
      return;
    }

    if (book.availability <= 0) {
      await ctx.reply('К сожалению, эта книга больше не доступна.', {
        reply_markup: getBackToMenuKeyboard(),
      });
      return;
    }

    // Prefill name from Telegram
    const prefilledName = `${user.first_name || ''} ${user.last_name || ''}`.trim();
    
    updateSessionState(String(user.id), 'book_reserve_name', {
      bookData: book,
      prefilledName,
    });

    const keyboard = new Keyboard()
      .text('◀️ Назад')
      .row()
      .text('🏠 Главное меню')
      .resized();

    await ctx.reply(
      `Для бронирования книги "${book.title}" нам нужна ваша информация.\n\n` +
      `Введите ваше имя и фамилию (например: Иван Иванов):`,
      { reply_markup: keyboard }
    );
  } catch (error) {
    console.error('Error handling book reserve:', error);
    await ctx.reply('Произошла ошибка. Попробуйте позже.', {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}

export async function handleBookReserveNameInput(ctx: Context, name: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  if (session.state !== 'book_reserve_name') {
    await ctx.reply('Пожалуйста, начните бронирование заново.', {
      reply_markup: getBackToMenuKeyboard(),
    });
    return;
  }

  // Validate that name contains both first and last name
  const trimmedName = name.trim();
  const words = trimmedName.split(/\s+/).filter(word => word.length > 0);
  
  if (words.length < 2) {
    const keyboard = new Keyboard()
      .text('◀️ Назад')
      .row()
      .text('🏠 Главное меню')
      .resized();
    
    await ctx.reply(
      'Пожалуйста, введите ваше имя и фамилию (например: Иван Иванов):',
      { reply_markup: keyboard }
    );
    return;
  }

  if (!validateName(trimmedName)) {
    const keyboard = new Keyboard()
      .text('◀️ Назад')
      .row()
      .text('🏠 Главное меню')
      .resized();
    
    await ctx.reply(
      'Имя должно содержать от 2 до 100 символов. Попробуйте еще раз:',
      { reply_markup: keyboard }
    );
    return;
  }

  // Split name into first and last name
  const firstName = words[0];
  const lastName = words.slice(1).join(' ');

  updateSessionState(String(user.id), 'book_reserve_phone', {
    firstName,
    lastName,
    fullName: trimmedName,
  });

  const keyboard = new Keyboard()
    .text('◀️ Назад')
    .row()
    .text('🏠 Главное меню')
    .resized();

  await ctx.reply(
    'Отлично! Теперь введите номер телефона в формате:\n+7(000)000-00-00',
    { reply_markup: keyboard }
  );
}

export async function handleBookReservePhoneInput(ctx: Context, phone: string) {
  const user = ctx.from;
  if (!user) return;

  const session = getSession(String(user.id));
  if (session.state !== 'book_reserve_phone') {
    await ctx.reply('Пожалуйста, начните бронирование заново.', {
      reply_markup: getBackToMenuKeyboard(),
    });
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

  if (!session.data?.firstName || !session.data?.lastName || !session.data?.bookData) {
    await ctx.reply('Сессия истекла. Пожалуйста, начните бронирование заново.', {
      reply_markup: getBackToMenuKeyboard(),
    });
    clearSession(String(user.id));
    return;
  }

  const firstName = session.data.firstName;
  const lastName = session.data.lastName;
  const fullName = session.data.fullName || `${firstName} ${lastName}`;
  const book: Book = session.data.bookData;

  updateSessionState(String(user.id), 'book_reserve_quantity', {
    firstName,
    lastName,
    fullName,
    phone: formattedPhone,
    bookData: book,
  });

  const keyboard = new Keyboard();
  const maxQuantity = Math.min(book.availability, 5);
  
  for (let i = 1; i <= maxQuantity; i++) {
    keyboard.text(String(i));
    if (i % 3 === 0 || i === maxQuantity) {
      keyboard.row();
    }
  }
  
  keyboard.text('◀️ Назад').row().text('🏠 Главное меню').resized();

  await ctx.reply(
    `Выберите количество экземпляров (доступно: ${book.availability} шт.):`,
    { reply_markup: keyboard }
  );
}

export async function handleBookReserveQuantity(ctx: Context, quantityStr: string) {
  const user = ctx.from;
  if (!user) return;

  try {
    const quantity = parseInt(quantityStr);
    if (isNaN(quantity) || quantity < 1) {
      await ctx.reply('Неверное количество. Пожалуйста, выберите число из списка.', {
        reply_markup: getBackToMenuKeyboard(),
      });
      return;
    }

    const session = getSession(String(user.id));
    
    if (!session.data?.firstName || !session.data?.lastName || !session.data?.phone || !session.data?.bookData) {
      await ctx.reply('Сессия истекла. Пожалуйста, начните бронирование заново.', {
        reply_markup: getBackToMenuKeyboard(),
      });
      clearSession(String(user.id));
      return;
    }

    const book: Book = session.data.bookData;
    const firstName = session.data.firstName;
    const lastName = session.data.lastName;
    const fullName = session.data.fullName || `${firstName} ${lastName}`;

    if (quantity > book.availability) {
      await ctx.reply(
        `Недостаточно экземпляров. В наличии только ${book.availability} шт.`,
        { reply_markup: getBackToMenuKeyboard() }
      );
      return;
    }

    // Get username or use ID as fallback
    const telegramIdentifier = user.username 
      ? `@${user.username}` 
      : String(user.id);

    await sheetsService.createBookReservation({
      telegramId: telegramIdentifier,
      name: fullName,
      phone: session.data.phone,
      bookTitle: book.title,
      bookAuthor: book.author,
      bookPublisher: book.publisher,
      quantity,
      status: 'Active',
      // Pass firstName and lastName as additional properties
      firstName,
      lastName,
    } as any);

    const keyboard = new Keyboard()
      .text('🏠 Главное меню')
      .resized();

    await ctx.reply(
      `✅ Книга успешно забронирована!\n\n` +
      `📖 Книга: ${book.title}\n` +
      `✍️ Автор: ${book.author}\n` +
      `📦 Количество: ${quantity} шт.\n` +
      `👤 Ваше имя: ${fullName}\n` +
      `📞 Телефон: ${session.data.phone}\n\n` +
      `📍 Вы можете забрать книгу по адресу: Ленина 10\n\n` +
      `Книга будет зарезервирована для вас.`,
      { reply_markup: keyboard }
    );

    clearSession(String(user.id));
  } catch (error) {
    console.error('Error creating book reservation:', error);
    await ctx.reply(
      'Произошла ошибка при бронировании. Попробуйте позже.',
      { reply_markup: getBackToMenuKeyboard() }
    );
  }
}

export async function handleMyBookReservations(ctx: Context) {
  try {
    const user = ctx.from;
    if (!user) return;

    // Get username or use ID as fallback
    const telegramIdentifier = user.username 
      ? `@${user.username}` 
      : user.id;
    const reservations = await sheetsService.getUserBookReservations(telegramIdentifier);

    if (reservations.length === 0) {
      await ctx.reply('У вас нет активных бронирований книг.', {
        reply_markup: getBackToMenuKeyboard(),
      });
      return;
    }

    let message = '📚 Ваши бронирования книг:\n\n';

    reservations.forEach((res, index) => {
      message += `${index + 1}. ${res.bookTitle}\n`;
      message += `   Автор: ${res.bookAuthor}\n`;
      if (res.bookPublisher) {
        message += `   Издательство: ${res.bookPublisher}\n`;
      }
      message += `   Количество: ${res.quantity} шт.\n`;
      message += `   Статус: ${res.status}\n\n`;
    });

    const reservationsList = reservations.map(res => ({
      id: res.id,
      bookTitle: res.bookTitle,
    }));

    await ctx.reply(message, {
      reply_markup: getMyBookReservationsKeyboard(reservationsList),
    });
  } catch (error) {
    console.error('Error handling my book reservations:', error);
    await ctx.reply('Произошла ошибка. Попробуйте позже.', {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}

export async function handleBookReservationCancel(ctx: Context, reservationId: string) {
  try {
    const user = ctx.from;
    if (!user) return;

    // Get username or use ID as fallback - pass as-is, let service handle normalization
    const telegramIdentifier = user.username 
      ? `@${user.username}` 
      : user.id;
    
    console.log(`Cancelling book reservation ${reservationId} for user ${telegramIdentifier}`);
    await sheetsService.cancelBookReservation(telegramIdentifier, reservationId);

    await ctx.reply(
      `✅ Бронирование книги отменено.`,
      { reply_markup: getBackToMenuKeyboard() }
    );
  } catch (error) {
    console.error('Error cancelling book reservation:', error);
    await ctx.reply('Произошла ошибка при отмене бронирования.', {
      reply_markup: getBackToMenuKeyboard(),
    });
  }
}


