import dotenv from "dotenv";
import { BotConfig } from "../types";

dotenv.config();

export const config: BotConfig = {
  telegramToken: process.env.TELEGRAM_BOT_TOKEN || "",
  googleSheetsId: process.env.GOOGLE_SHEETS_ID || "", // Main/default sheet ID
  // Optional: separate sheet IDs for different data types
  googleSheetsIdBooks: process.env.GOOGLE_SHEETS_ID_BOOKS || process.env.GOOGLE_SHEETS_ID || "",
  googleSheetsIdEvents: process.env.GOOGLE_SHEETS_ID_EVENTS || process.env.GOOGLE_SHEETS_ID || "",
  googleSheetsIdReservations: process.env.GOOGLE_SHEETS_ID_RESERVATIONS || process.env.GOOGLE_SHEETS_ID || "",
  googleServiceAccountEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "",
  googlePrivateKey: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n") || "",
  adminIds: (process.env.ADMIN_IDS || "")
    .split(",")
    .map((id) => parseInt(id.trim()))
    .filter((id) => !isNaN(id)),
  welcomeMessage:
    process.env.WELCOME_MESSAGE ||
    "Добро пожаловать в книжный магазин Искатель! Выберите действие:",
  reservationLookaheadDays: parseInt(
    process.env.RESERVATION_LOOKAHEAD_DAYS || "14"
  ),
  telegramChannelUrl: process.env.TELEGRAM_CHANNEL_URL || "",
  webhookUrl: process.env.WEBHOOK_URL,
  port: parseInt(process.env.PORT || "3000"),
};

// Validate required config
if (!config.telegramToken) {
  throw new Error("TELEGRAM_BOT_TOKEN is required");
}
if (!config.googleServiceAccountEmail || !config.googlePrivateKey) {
  console.warn("Warning: Google Sheets credentials not configured. Bot will not be able to access Google Sheets.");
}
