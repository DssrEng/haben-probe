import { germanDay } from "@haben/core";

/** Heutiges Datum in Deutschland als YYYY-MM-DD */
export function today(now = new Date()): string {
  const e2eToday = process.env.E2E_TODAY;
  const e2eDate = e2eToday && /^\d{4}-\d{2}-\d{2}$/.test(e2eToday) ? new Date(`${e2eToday}T00:00:00.000Z`) : null;
  if (e2eDate && Number.isFinite(e2eDate.getTime()) && e2eDate.toISOString().slice(0, 10) === e2eToday) return e2eToday;
  return germanDay(now);
}
