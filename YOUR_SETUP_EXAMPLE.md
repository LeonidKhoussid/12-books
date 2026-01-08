# Пример настройки для вашей структуры

У вас:
- **Книги** → в одном файле Google Sheets на определенном листе (странице)
- **События и бронирования** → в другом файле Google Sheets, но на разных листах (страницах)

---

## Решение

Код уже поддерживает работу с разными листами в одном файле! Каждый тип данных использует свой лист:

### Файл с книгами:
- **Лист "Inventory"** → для поиска книг

### Файл с событиями и бронированиями:
- **Лист "Event List"** → список мероприятий
- **Лист "Event Registrations"** → регистрации на мероприятия
- **Лист "Reservations"** → бронирования столов

Просто укажите правильные ID файлов в `.env`, и код автоматически будет использовать нужные листы в каждом файле.

---

## Настройка .env файла

```env
# Telegram Bot
TELEGRAM_BOT_TOKEN=ваш_токен_бота

# Google Sheets API - Credentials
GOOGLE_SERVICE_ACCOUNT_EMAIL=iskatel-bot@project-id.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# Google Sheets IDs
# Файл с книгами (лист "Inventory")
GOOGLE_SHEETS_ID_BOOKS=id_файла_с_книгами

# Файл с событиями и бронированиями (разные листы в одном файле)
GOOGLE_SHEETS_ID_EVENTS=id_файла_с_событиями_и_бронированиями
GOOGLE_SHEETS_ID_RESERVATIONS=id_файла_с_событиями_и_бронированиями  # Тот же ID!

# Подписчики (если в том же файле, что и события, или отдельно)
GOOGLE_SHEETS_ID_SUBSCRIBERS=id_файла_с_событиями_и_бронированиями  # Или отдельный файл

# Admin IDs
ADMIN_IDS=ваш_telegram_id
```

---

## Как это работает

Код автоматически использует разные листы в каждом файле:

### Файл с книгами (GOOGLE_SHEETS_ID_BOOKS):
- **Лист "Inventory"** → для поиска и отображения книг
- **Лист "Book Requests"** → для запросов книг (если используете)

### Файл с событиями и бронированиями (GOOGLE_SHEETS_ID_EVENTS и GOOGLE_SHEETS_ID_RESERVATIONS):
- **Лист "Event List"** → для списка мероприятий
- **Лист "Event Registrations"** → для регистраций на мероприятия
- **Лист "Reservations"** → для бронирований столов
- **Лист "Subscribers"** → для подписчиков (если используете)

⚠️ **Важно:** 
- Убедитесь, что лист с книгами называется именно **"Inventory"** (если название другое, нужно обновить код)
- Убедитесь, что листы в файле с событиями называются точно так же: **"Event List"**, **"Event Registrations"**, **"Reservations"**

---

## Пример

Допустим:
- Файл с книгами имеет ID: `1abc123xyz456`
- Файл с событиями и бронированиями имеет ID: `2def456uvw789`

Тогда в `.env`:

```env
GOOGLE_SHEETS_ID_BOOKS=1abc123xyz456
GOOGLE_SHEETS_ID_EVENTS=2def456uvw789
GOOGLE_SHEETS_ID_RESERVATIONS=2def456uvw789
GOOGLE_SHEETS_ID_SUBSCRIBERS=2def456uvw789
```

Или можно использовать основную переменную:

```env
GOOGLE_SHEETS_ID=2def456uvw789  # Основной файл (события и бронирования)
GOOGLE_SHEETS_ID_BOOKS=1abc123xyz456  # Файл с книгами
```

В этом случае события и бронирования будут использовать `GOOGLE_SHEETS_ID`, а книги - `GOOGLE_SHEETS_ID_BOOKS`.

---

## Структура листов в файле с событиями и бронированиями

Убедитесь, что в файле есть следующие листы:

### Лист "Event List"
Колонки: Event ID, Name, Description, Date, Time, Capacity, Status, Poster URL

### Лист "Event Registrations"
Колонки: Timestamp, Telegram ID, Name, Phone, Event ID, Status

### Лист "Reservations"
Колонки: Timestamp, Telegram ID, Name, Phone, Date, Time, People, Status

### Лист "Subscribers" (опционально)
Колонки: Timestamp, Telegram ID, Name

---

## Структура листов в файле с книгами

### Лист "Inventory"
Колонки: Title, Author, Availability, Category, Price, Publisher, Image URL

### Лист "Book Requests" (опционально)
Колонки: Timestamp, Telegram ID, Name, Phone, Query Text, Status

---

## Важно: Доступ Service Account

⚠️ **Добавьте Service Account в доступ к ОБОИМ файлам:**

1. Откройте файл с книгами
   - Share → вставьте email Service Account → Editor → Save

2. Откройте файл с событиями и бронированиями
   - Share → вставьте email Service Account → Editor → Save

---

## Проверка

После настройки:
1. Убедитесь, что оба файла доступны для Service Account
2. Убедитесь, что в каждом файле есть нужные листы с правильными названиями
3. Запустите бота: `npm run build && npm start`
4. Проверьте логи - не должно быть ошибок

---

## Итого

Для вашей структуры используйте:

```env
GOOGLE_SHEETS_ID_BOOKS=id_файла_с_книгами
GOOGLE_SHEETS_ID_EVENTS=id_файла_с_событиями
GOOGLE_SHEETS_ID_RESERVATIONS=id_файла_с_событиями  # Тот же ID!
```

Код автоматически будет использовать разные листы в одном файле! 🎉

