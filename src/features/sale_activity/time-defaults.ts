/**
 * Default work window for a new record: the current time rounded down to
 * the nearest half-hour, plus one hour. Existing records never use this.
 */
export function getDefaultWorkTimeRange(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const valueOf = (type: Intl.DateTimeFormatPart["type"]) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const currentMinutes = valueOf("hour") * 60 + valueOf("minute");
  let startMinutes = Math.floor(currentMinutes / 30) * 30;

  // The API validates that start_time < end_time on the same activity_date.
  // Keep the default inside the same day when the current time is near midnight.
  if (startMinutes >= 23 * 60) startMinutes = 22 * 60 + 30;

  const format = (minutes: number) =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

  return { start: format(startMinutes), end: format(startMinutes + 60) };
}

export function getTodayBangkok(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const valueOf = (type: Intl.DateTimeFormatPart["type"]) => parts.find((part) => part.type === type)?.value ?? "";
  return `${valueOf("year")}-${valueOf("month")}-${valueOf("day")}`;
}

/** Earliest selectable activity date for the configured backdate window. */
export function getBangkokDateDaysBefore(days: number, now = new Date()) {
  const date = new Date(`${getTodayBangkok(now)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - Math.max(0, Number(days) || 0));
  return date.toISOString().slice(0, 10);
}
