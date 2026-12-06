import { SITE_TIME_ZONE_OFFSET } from "./config.ts";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function parts(publishedOn: string): { year: number; month: number; day: number } {
  const [year = 0, month = 0, day = 0] = publishedOn.split("-").map(Number);
  return { year, month, day };
}

export function isoDateTime(publishedOn: string): string {
  return `${publishedOn}T00:00:00${SITE_TIME_ZONE_OFFSET}`;
}

export function rfc822Date(publishedOn: string): string {
  const { year, month, day } = parts(publishedOn);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const weekday = DAYS[date.getUTCDay()];
  const offset = SITE_TIME_ZONE_OFFSET.replace(":", "");
  return `${weekday}, ${String(day).padStart(2, "0")} ${MONTHS[month - 1]} ${yearOf(publishedOn)} 00:00:00 ${offset}`;
}

export function displayDate(publishedOn: string): string {
  return publishedOn.replaceAll("-", ".");
}

export function displayMonthDay(publishedOn: string): string {
  return publishedOn.slice(5).replace("-", ".");
}

export function yearOf(publishedOn: string): string {
  return publishedOn.slice(0, 4);
}
