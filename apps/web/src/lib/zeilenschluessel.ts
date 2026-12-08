/**
 * Schlüssel für Zeilen in Formularen (React-`key`, Fehler je Position), ein Zähler für alle Formulare. Er muss nur
 * innerhalb eines Tabs eindeutig sein; `crypto.randomUUID` ginge nur über HTTPS, und Haben läuft auch ohne.
 */
let letzter = 0;

export const neuerZeilenschluessel = (): number => ++letzter;
