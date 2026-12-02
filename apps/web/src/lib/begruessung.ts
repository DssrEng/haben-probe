import { germanDay } from "@haben/core";

/**
 * Begrüßung auf der Übersicht: Gruß nach Tageszeit mit Vornamen, darunter ein ermutigender Satz. Bewusst ohne Zahlen,
 * Fristen und Mahnungen; was ansteht, steht darunter unter „Zu erledigen“. Gerechnet in deutscher Zeit wie
 * `lib/format.ts`, damit Server und Browser denselben Text zeigen.
 */

const stundeFormat = new Intl.DateTimeFormat("de-DE", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Berlin" });

/** Allgemeine Sätze, je Tag einer, damit der Text nicht bei jedem Aufruf der Seite wechselt */
export const SAETZE = [
  "Schön, dass du da bist. Bereit für deine Buchhaltung?",
  "Ordnung schaffen fühlt sich gut an.",
  "Jeder Beleg zählt, und du hast sie im Griff.",
  "Heute ist ein guter Tag für saubere Zahlen.",
  "Kleine Schritte, klarer Überblick.",
  "Du machst das selbst, und das ist stark.",
  "Schön, dich zu sehen. Los geht’s!",
  "Mit dir bleibt alles im Lot.",
] as const;

/** Erster Vorname aus dem Namen des Kontos; Titel wie „Dr.“ fallen weg. Kein Name, oder nur eine E-Mail-Adresse: null */
export function vorname(name: string): string | null {
  const wort = name
    .trim()
    .split(/\s+/)
    .find((teil) => teil !== "" && !teil.endsWith("."));
  if (!wort || wort.includes("@")) return null;
  return wort;
}

function grussNachStunde(stunde: number): string {
  if (stunde >= 5 && stunde < 11) return "Guten Morgen";
  if (stunde >= 18 && stunde < 23) return "Guten Abend";
  return "Hallo";
}

/** „Guten Morgen, Erika“; ohne Vornamen nur der Gruß */
export function gruss(name: string, jetzt = new Date()): string {
  const anrede = grussNachStunde(Number(stundeFormat.formatToParts(jetzt).find((teil) => teil.type === "hour")?.value));
  const vor = vorname(name);
  return vor ? `${anrede}, ${vor}` : anrede;
}

/**
 * Der Satz unter dem Gruß: ein Anlass, wenn einer passt (alles erledigt, Jahreswechsel, Monatsanfang, Wochenanfang
 * und -ende), sonst einer der allgemeinen Sätze, je Kalendertag fest.
 */
export function ermutigung(jetzt = new Date(), allesErledigt = false): string {
  if (allesErledigt) return "Alles erledigt. Genieß den Moment!";
  const tag = germanDay(jetzt);
  const [jahr, monat, tagImMonat] = tag.split("-").map(Number) as [number, number, number];
  if (monat === 1 && tagImMonat <= 7) return "Neues Jahr, neuer Schwung. Schön, dass du da bist.";
  if (monat === 12 && tagImMonat >= 15) return "Das Jahr ist fast geschafft. Gut gemacht!";
  if (tagImMonat <= 3) return "Neuer Monat, frischer Start.";
  const wochentag = new Date(Date.UTC(jahr, monat - 1, tagImMonat)).getUTCDay();
  if (wochentag === 1) return "Guter Start in die Woche!";
  if (wochentag === 5) return "Fast Wochenende. Schön, dass du noch vorbeischaust.";
  const tageSeitEpoche = Math.floor(Date.parse(tag) / 86_400_000);
  return SAETZE[tageSeitEpoche % SAETZE.length] as string;
}
