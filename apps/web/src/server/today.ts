import { germanDay } from "@haben/core";

/** Heutiges Datum in Deutschland als YYYY-MM-DD */
export function today(now = new Date()): string {
  const e2eToday = process.env.E2E_TODAY;
  if (e2eToday && /^\d{4}-\d{2}-\d{2}$/.test(e2eToday)) return e2eToday;
  return germanDay(now);
}
