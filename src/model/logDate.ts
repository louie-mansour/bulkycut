const rolloverHour = 3;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function logDateOf(eatenAt: Date, timeZone: string): string {
  const local = localDateAndHour(eatenAt, timeZone);
  // The rollover is compared on the local clock, not by subtracting 3 hours from the
  // instant: on a DST change the two disagree (3:30 am on spring-forward day is only
  // two real hours after midnight).
  return local.hour < rolloverHour ? previousDate(local.date) : local.date;
}

export function previousDate(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

// The last `count` days up to and including today, earliest first.
export function lastDays(today: string, count: number): string[] {
  const days = [today];
  while (days.length < count) days.unshift(previousDate(days[0]!));
  return days;
}

export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / MS_PER_DAY;
}

export function localDateAndHour(instant: Date, timeZone: string): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  return { date: `${part("year")}-${part("month")}-${part("day")}`, hour: Number(part("hour")) };
}
