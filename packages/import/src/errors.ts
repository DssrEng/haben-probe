/** Die Datei ist kein unterstützter Kontoauszug oder ist beschädigt. */
export class StatementParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatementParseError";
  }
}

/** Für die Abrechnung in Fremdwährung fehlt der Umsatzsteuer-Umrechnungskurs ihres Monats (JJJJ-MM); nichts wird importiert, bis er vorliegt. */
export class KursFehltError extends StatementParseError {
  constructor(
    readonly currency: string,
    readonly month: string,
  ) {
    super(
      `Für ${currency} fehlt der Umsatzsteuer-Umrechnungskurs ${month.slice(5, 7)}/${month.slice(0, 4)}. Trage ihn unter Einstellungen › Umrechnungskurse ein und importiere die Abrechnung dann erneut; bis dahin übernimmt Haben nichts davon.`,
    );
    this.name = "KursFehltError";
  }
}
