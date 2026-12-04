// Daytime slots are generated in local wall time then converted using the IANA zone.
export const ZONE = "America/New_York";
let dayFormatter: Intl.DateTimeFormat | undefined;
const getDayFormatter = () =>
  (dayFormatter ??= new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }));
export function localDay(date: Date) {
  return getDayFormatter().format(date);
}
let timeFormatter: Intl.DateTimeFormat | undefined;
const getTimeFormatter = () =>
  (timeFormatter ??= new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }));
const daylightOffsets = new Map<string, number>();
export function localToUTC(day: string, hour: number, minute: number) {
  let t = new Date(
    `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`,
  ).getTime();
  const desired = t;
  const cached = hour >= 6 ? daylightOffsets.get(day) : undefined;
  if (cached !== undefined) return new Date(t + cached).toISOString();
  for (let i = 0; i < 3; i++) {
    const parts = getTimeFormatter().formatToParts(new Date(t));
    const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const displayed = Date.parse(
      `${v.year}-${v.month}-${v.day}T${v.hour}:${v.minute}:00Z`,
    );
    if (displayed === desired) break;
    t += desired - displayed;
  }
  if (hour >= 6) {
    if (daylightOffsets.size > 366) daylightOffsets.clear();
    daylightOffsets.set(day, t - desired);
  }
  return new Date(t).toISOString();
}
export function slots(
  day: string,
  count = 7,
  random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
) {
  if (!Number.isInteger(count) || count < 1 || count > 10)
    throw new Error("invalid_daily_volume");
  return Array.from({ length: count }, (_, i) => {
    const base = 10 * 60 + Math.round((i * 11 * 60) / Math.max(1, count - 1));
    const minutes = base + Math.floor(random() * 31) - 15;
    return localToUTC(day, Math.floor(minutes / 60), minutes % 60);
  });
}
export function nextDay(day: string, n = 1) {
  return new Date(Date.parse(day + "T12:00:00Z") + n * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function retryAt(
  attempt: number,
  now = Date.now(),
  random = Math.random,
) {
  return new Date(
    now +
      Math.min(3600000, 60000 * 2 ** Math.max(0, attempt - 1)) *
        (0.8 + random() * 0.4),
  ).toISOString();
}
