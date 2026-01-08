# Telegram Bot "Искатель" (Seeker Bookstore Bot)

Telegram bot for the bookstore "Искатель" that handles event registrations, book requests, meeting table reservations, and subscription to new arrivals.

## Features

- 📅 **Event Registration** - Register for bookstore events with capacity management
- 📚 **Book Requests** - Search inventory and request books
- 🪑 **Meeting Table Reservations** - Reserve tables for meetings (Mon-Thu, specific time slots)
- 🔔 **New Arrivals Subscription** - Subscribe to notifications about new books
- ⏰ **Reminders** - Automatic 24-hour reminders for events and reservations
- 👥 **Admin Broadcast** - Send messages to all subscribers

## Tech Stack

- **Node.js** (LTS)
- **TypeScript**
- **grammY** - Telegram Bot API framework
- **Google Sheets API** - Data storage
- **node-cron** - Scheduled reminders
- **Express** - Webhook server (optional)

## Prerequisites

1. Node.js LTS (v18 or higher)
2. Telegram Bot Token (from [@BotFather](https://t.me/BotFather))
3. Google Service Account credentials
4. Google Sheets document with required tabs

## Setup Instructions

### 1. Clone and Install

```bash
git clone <repository-url>
cd 12-books-bot
npm install
```

### 2. Google Service Account Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the **Google Sheets API**
4. Go to **IAM & Admin** → **Service Accounts**
5. Create a new service account
6. Download the JSON key file
7. Extract the following from the JSON:
   - `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `private_key` → `GOOGLE_PRIVATE_KEY` (keep the `\n` characters)

### 3. Google Sheets Setup

Create a Google Sheet with the following tabs (sheets):

#### **Inventory** (Columns: A-H)

- Title
- Author
- Availability
- Category (optional)
- Price (optional)
- Publisher (optional)
- Image URL (optional)

#### **Event List** (Columns: A-H)

- Event ID
- Name
- Description
- Date (format: DD.MM.YYYY)
- Time (format: HH:MM)
- Capacity (optional, number)
- Poster URL (optional)
- Status (open/closed)

#### **Event Registrations** (Columns: A-F)

- Timestamp
- Telegram ID
- Name
- Phone
- Event ID
- Status (Registered/Cancelled)

#### **Reservations** (Columns: A-H)

- Timestamp
- Telegram ID
- Name
- Phone
- Date (format: DD.MM.YYYY)
- Time (format: HH:MM)
- People (number)
- Status (Active/Cancelled)

#### **Book Requests** (Columns: A-F)

- Timestamp
- Telegram ID
- Name
- Phone
- Query text
- Status (New/Processed)

#### **Subscribers** (Columns: A-C)

- Timestamp
- Telegram ID
- Name

**Important:** Share the Google Sheet with the service account email (from step 2) and give it **Editor** permissions.

### 4. Environment Variables

1. Copy `.env.example` to `.env`:

   ```bash
   cp .env.example .env
   ```

2. Edit `.env` and fill in the required variables:

   **Required:**

   - `TELEGRAM_BOT_TOKEN` - Your bot token from @BotFather
   - `ADMIN_IDS` - Your Telegram user ID(s), comma-separated (get from [@userinfobot](https://t.me/userinfobot))

   **Optional:**

   - `WELCOME_MESSAGE` - Custom welcome message (default: "Добро пожаловать в книжный магазин Искатель! Выберите действие:")
   - `RESERVATION_LOOKAHEAD_DAYS` - Days ahead for reservations (default: 14)
   - `WEBHOOK_URL` - Webhook URL if using webhook mode (leave empty for long polling)
   - `PORT` - Server port for webhook (default: 3000)

   **Google Sheets (Optional - bot uses CSV files by default):**

   - `GOOGLE_SHEETS_ID` - Google Sheets document ID
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL` - Service account email
   - `GOOGLE_PRIVATE_KEY` - Private key from JSON (keep `\n` characters)

See `.env.example` for detailed comments on each variable.

### 5. Build and Run

```bash
# Build TypeScript
npm run build

# Run in production
npm start

# Or run in development mode
npm run dev
```

## Deployment

### Option 1: VPS (Recommended)

1. Set up a VPS (Ubuntu/Debian)
2. Install Node.js LTS
3. Clone the repository
4. Copy `.env.example` to `.env` and configure environment variables (see Setup section)
5. Use PM2 or systemd to run the bot:

```bash
# Install PM2
npm install -g pm2

# Start bot
pm2 start dist/index.js --name iskatel-bot

# Save PM2 configuration
pm2 save
pm2 startup
```

### Option 2: Railway/Render (Serverless)

1. Connect your repository to Railway/Render
2. Set environment variables in the platform dashboard (see `.env.example` for reference)
3. Set `WEBHOOK_URL` to your platform URL + `/webhook`
4. Deploy

### Option 3: Long Polling (Development/Simple VPS)

If you don't set `WEBHOOK_URL`, the bot will run in long polling mode (simpler, but less efficient for production).

## Usage

### User Commands

- `/start` - Start the bot and show main menu

### Admin Commands

- `/broadcast <message>` - Send a message to all subscribers (admin only)

### Main Menu Options

1. **Register for an event** - Browse and register for upcoming events
2. **Request a book** - Search inventory or request a book
3. **Reserve a meeting table** - Book a table for meetings
4. **Subscribe to new arrivals** - Get notified about new books
5. **My registrations** - View and cancel event registrations
6. **My reservations** - View and cancel table reservations

## Reminder System

The bot automatically sends reminders 24 hours before:

- Events (to all registered users)
- Reservations (to the person who made the reservation)

Reminders run via a cron job that checks every hour.

## Phone Number Format

The bot accepts phone numbers in the following formats:

- `+7(000)000-00-00` (preferred)
- `80000000000` (11 digits starting with 8)
- `70000000000` (11 digits starting with 7)
- `0000000000` (10 digits)

All formats are automatically converted to `+7(000)000-00-00`.

## Reservation Rules

- Only Monday through Thursday
- Time slots: 15:00, 17:00, 19:00
- Duration: 2 hours per slot
- Maximum 8 people per reservation
- One reservation per time slot

## Error Handling

The bot includes comprehensive error handling:

- Graceful handling of Google Sheets API errors
- Rate limit protection
- Input validation
- User-friendly error messages
- Logging for debugging

## Project Structure

```
12-books-bot/
├── src/
│   ├── config/          # Configuration
│   ├── handlers/        # Bot command handlers
│   │   ├── events.ts
│   │   ├── books.ts
│   │   ├── reservations.ts
│   │   ├── subscribe.ts
│   │   └── admin.ts
│   ├── services/        # External services
│   │   ├── sheets.ts    # Google Sheets integration
│   │   └── reminders.ts # Reminder system
│   ├── types/           # TypeScript types
│   ├── utils/           # Utilities
│   │   ├── keyboards.ts
│   │   ├── session.ts
│   │   └── validation.ts
│   └── index.ts         # Main entry point
├── dist/                # Compiled JavaScript
├── .env                 # Environment variables (not in git)
├── .env.example         # Example environment file
├── package.json
├── tsconfig.json
└── README.md
```

## Troubleshooting

### Bot doesn't respond

1. Check that `TELEGRAM_BOT_TOKEN` is correct
2. Verify the bot is running: `pm2 status` or check logs
3. Check logs for errors: `pm2 logs iskatel-bot`

### Google Sheets errors

1. Verify service account email has access to the sheet
2. Check that `GOOGLE_PRIVATE_KEY` includes `\n` characters
3. Ensure all required sheet tabs exist
4. Verify column headers match exactly

### Reminders not sending

1. Check cron is running (should log "Reminder service started")
2. Verify event/reservation dates are in correct format (DD.MM.YYYY)
3. Check bot logs for reminder errors

## Support

For issues or questions, please check:

1. Bot logs
2. Google Sheets API quotas
3. Telegram Bot API status

## License

ISC

## Maintenance

The bot is designed to be maintainable by updating only Google Sheets:

- Add events → Add rows to "Event List"
- Update inventory → Edit "Inventory" sheet
- View registrations → Check "Event Registrations" sheet
- View book requests → Check "Book Requests" sheet

No code changes needed for day-to-day operations!
