import { Event } from "../types";
import { parseDate } from "./validation";

/**
 * Generate iCal (.ics) file content for an event
 * Works with iOS Calendar, Android Calendar, Google Calendar, Outlook, etc.
 */
export function generateICal(event: Event): string {
  const eventDate = parseDate(event.date);
  if (!eventDate) {
    throw new Error("Invalid event date");
  }

  // Parse time - handle formats like "5:30" (without leading zero) and "05:30"
  const timeStr = event.time.trim();
  const timeParts = timeStr.split(":");
  if (timeParts.length !== 2) {
    throw new Error("Invalid event time");
  }
  const hours = parseInt(timeParts[0]);
  const minutes = parseInt(timeParts[1]);
  if (
    isNaN(hours) ||
    isNaN(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    throw new Error("Invalid event time");
  }
  eventDate.setHours(hours, minutes, 0, 0);

  // End time (default to 2 hours after start)
  const endDate = new Date(eventDate);
  endDate.setHours(endDate.getHours() + 2);

  // Format dates for iCal (UTC format: YYYYMMDDTHHMMSSZ)
  const formatICalDate = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    const second = String(date.getSeconds()).padStart(2, "0");
    return `${year}${month}${day}T${hour}${minute}${second}`;
  };

  const dtstart = formatICalDate(eventDate);
  const dtend = formatICalDate(endDate);
  const dtstamp = formatICalDate(new Date());

  // Escape text for iCal format
  const escapeText = (text: string): string => {
    return text
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\n/g, "\\n");
  };

  const summary = escapeText(event.name);
  const description = escapeText(event.description || "");
  const location = escapeText("Книжный магазин Искатель");

  const ical = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Искатель//Event Calendar//RU",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.eventId}@iskatel-bot`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${dtstart}`,
    `DTEND:${dtend}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    `LOCATION:${location}`,
    "STATUS:CONFIRMED",
    "SEQUENCE:0",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  return ical;
}

/**
 * Generate Google Calendar URL
 * Works on both iOS and Android - opens in browser/app
 */
export function generateGoogleCalendarUrl(event: Event): string {
  const eventDate = parseDate(event.date);
  if (!eventDate) {
    throw new Error("Invalid event date");
  }

  // Parse time - handle formats like "5:30" (without leading zero) and "05:30"
  const timeStr = event.time.trim();
  const timeParts = timeStr.split(":");
  if (timeParts.length !== 2) {
    throw new Error("Invalid event time");
  }
  const hours = parseInt(timeParts[0]);
  const minutes = parseInt(timeParts[1]);
  if (
    isNaN(hours) ||
    isNaN(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    throw new Error("Invalid event time");
  }
  eventDate.setHours(hours, minutes, 0, 0);

  // End time (default to 2 hours after start)
  const endDate = new Date(eventDate);
  endDate.setHours(endDate.getHours() + 2);

  // Format dates for Google Calendar (YYYYMMDDTHHMMSS)
  // Google Calendar interprets this as local time in the user's timezone
  const formatGoogleDate = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    const second = String(date.getSeconds()).padStart(2, "0");
    return `${year}${month}${day}T${hour}${minute}${second}`;
  };

  const startDateStr = formatGoogleDate(eventDate);
  const endDateStr = formatGoogleDate(endDate);
  const dates = `${startDateStr}/${endDateStr}`;

  // Encode parameters properly
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.name,
    dates: dates,
    details: event.description || "",
    location: "Книжный магазин Искатель",
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Generate Apple Calendar URL (iOS)
 * Opens directly in iOS Calendar app
 */
export function generateAppleCalendarUrl(event: Event): string {
  const eventDate = parseDate(event.date);
  if (!eventDate) {
    throw new Error("Invalid event date");
  }

  // Parse time - handle formats like "5:30" (without leading zero) and "05:30"
  const timeStr = event.time.trim();
  const timeParts = timeStr.split(":");
  if (timeParts.length !== 2) {
    throw new Error("Invalid event time");
  }
  const hours = parseInt(timeParts[0]);
  const minutes = parseInt(timeParts[1]);
  if (
    isNaN(hours) ||
    isNaN(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    throw new Error("Invalid event time");
  }
  eventDate.setHours(hours, minutes, 0, 0);

  // End time (default to 2 hours after start)
  const endDate = new Date(eventDate);
  endDate.setHours(endDate.getHours() + 2);

  // Format dates for Apple Calendar (YYYYMMDDTHHMMSS)
  const formatAppleDate = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    const second = String(date.getSeconds()).padStart(2, "0");
    return `${year}${month}${day}T${hour}${minute}${second}`;
  };

  const startDate = formatAppleDate(eventDate);
  const endDateStr = formatAppleDate(endDate);

  // Apple Calendar URL format
  const title = encodeURIComponent(event.name);
  const location = encodeURIComponent("Книжный магазин Искатель");
  const notes = encodeURIComponent(event.description || "");
  const start = encodeURIComponent(startDate);
  const end = encodeURIComponent(endDateStr);

  return `webcal://p01-calendarws.icloud.com/ca/subscribe/1/${title}?start=${start}&end=${end}&location=${location}&notes=${notes}`;
}
