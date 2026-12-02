# Plan: #270 Teil 3b — im Bankabgleich direkt auf ein eigenes Aufwandskonto buchen

Entwurf, zur Prüfung. Umgesetzt ist hier noch nichts.

## Worum es geht

Issue #270 ist ein Wunsch von well100, Einzelunternehmer mit SKR03: eigene Sachkonten, damit nicht jede Ausgabe auf das eine Konto ihrer Kategorie muss. firsttris hat den Umfang in drei Teile geschnitten, Teil 1 bis 3a sind gebaut und gemergt. Offen ist Teil 3b, das Buchen auf ein eigenes Aufwandskonto im Bankabgleich ohne Beleg, für Ausgaben.

Daran hängt #313, die Kostenstellen. Solange eine Zahlung ohne Beleg nur die Kategorie kennt, fehlt sie in einer Auswertung, die auf das eigene Konto sieht.

## Was heute dasteht

- `own_accounts` mit Kontenrahmen, Nummer, Name, `parent_category`, Archiv und den Prüfungen beim Anlegen: PR #695, gemergt am 12.11.
- `own_account_id` an `documents` und `document_splits`, die Belegbuchung nimmt die Kontonummer: PR #794, 13.11. Das Muster steht in `apps/web/src/server/modules/belege/belegbuchung.ts`, `eigene.get(eine.ownAccountId)` geht als Kontoparameter in `documentPosting`.
- Die Oberfläche dazu, in den Einstellungen, am Beleg und in der Aufteilungszeile: PR #842, 15.11. Der Baustein heißt `EigenesKontoWahl` in `apps/web/src/components/EigenesKontoWahl.tsx`, mit `passendesKonto` als Hilfsfunktion.
- Direkt buchen auf eine Kategorie: PR #405, 08.11.

## Was fehlt

Die Verbindung der beiden Hälften. Eine Direktbuchung kennt heute nur Kategorie und Steuersatz.

- Kern: `KategorieAngabe` in `packages/core/src/direkt-kategorie.ts` Zeile 52, `kategoriePosting` Zeile 120 baut die Zeilen aus `EXPENSE_CATEGORIES[kategorie][kontenrahmen]` und `accounts.bank`.
- Server: `kategorieAngabeSchema` in `apps/web/src/server/modules/bank/direkt-kategorie.ts` Zeile 28, `kategoriebuchung` Zeile 40.
- Gespeichert wird an `allocations.category` und `allocations.tax_rate`, ein eigenes Konto hat dort kein Feld.
- Oberfläche: `KategorieWahl` in `apps/web/src/components/KategorieFelder.tsx` Zeile 8, zwei Felder, Kategorie und Steuersatz.

## Entscheidungen, die dieser Plan trifft

**Ein eigenes Konto wird nur zur passenden Kategorie angeboten.** In Frage kommen eigene Aufwandskonten der Firma, deren `parent_category` genau die gewählte Kategorie ist, und die nicht archiviert sind. Grund: Das Konto erbt die Zuordnung über `parent_category`, EÜR und Voranmeldung lesen die Kategorie. Ein Konto aus einer fremden Kategorie würde die gebuchte Kontonummer gegen die gelesene Kategorie drehen. Dieselbe Regel gilt schon in `EigenesKontoWahl` und `passendesKonto`. Wenn es weiter sein soll, etwa über die Kontenklasse, ist das eine eigene Entscheidung und gehört nicht in diesen Schritt.

**Das Konto ersetzt nur die Kontonummer, nichts anderes.** `kategorieText` bleibt an der Kategorie, die Steuerprüfung `kategorieFehler` bleibt unverändert, die Voranmeldung liest weiter `allocations.category` und `allocations.tax_rate`. Das eigene Konto taucht in der Buchungszeile, im Journal und im Kontenblatt auf.

**Kein stilles Zurückfallen.** Zeigt die Zuordnung auf ein Konto, das nicht mehr passt, gibt es einen Klartextfehler, keine Buchung auf das Kategoriekonto.

**Rückwärts verträglich.** Die Spalte ist leer bei allen bestehenden Zuordnungen, sie buchen wie heute.

## Schritte

1. **Kern, `packages/core/src/direkt-kategorie.ts`.** `KategorieAngabe` bekommt `ownAccount?: { account: string; parentCategory: string } | null`, die Nummer und die geerbte Kategorie. `kategoriePosting` nimmt in der Ausgabezeile `angabe.ownAccount.account` statt `EXPENSE_CATEGORIES[kategorie][kontenrahmen]`. `kategorieFehler` bekommt eine Prüfung: eigene Konten nur bei Ausgaben, und `parentCategory` muss die Kategorie sein.
2. **Server, `direkt-kategorie.ts`.** `kategorieAngabeSchema` bekommt `ownAccountId: z.uuid().nullish()`. `kategoriebuchung` lädt das Konto aus `own_accounts`, prüft Kontenrahmen der Firma, nicht archiviert und `parent_category` gleich der Kategorie, und reicht Nummer und Elternkategorie in `kategoriePosting` weiter.
3. **Speichern, `allocations`.** Neue Spalte `own_account_id uuid` mit Fremdschlüssel auf `own_accounts.id`, ohne Kaskade, Migration über `db:generate`. Geschrieben wird sie zusammen mit `category` und `tax_rate`, gelesen von Journal und Kontenblatt. Gesperrt wie die übrigen Angaben der Zeile.
4. **Server-Funktion `getBankOverview`** in `apps/web/src/server/functions/bank.ts`: die eigenen Konten der Firma mitgeben, so wie `documents.ts` es mit `ownAccountsOverview()` schon tut. Nur Ausgaben brauchen sie, die Einnahmenseite liest sie nicht.
5. **Oberfläche.** `KategorieWahl` bekommt `ownAccountId: string`, leer heißt Konto der Kategorie. `DirektKategorieFelder` in `KategorieFelder.tsx` zeigt bei Ausgaben unter dem Steuersatz die `EigenesKontoWahl`, die schon existiert und von sich aus nur passende Konten anbietet. Wechselt die Kategorie, fällt ein nicht mehr passendes Konto über `passendesKonto` auf leer zurück.
6. **Aufladung bleibt außen vor.** `aufladungBuchung` bucht auf die Pflicht-Kostenkategorie eines Guthabens, ein eigenes Konto ändert daran nichts Fachliches und wäre eine zweite Baustelle. Wenn es gewünscht ist, kommt es in einem eigenen Schritt.

## Tests

- SKR03 und SKR04, Ausgabe mit eigenem Konto: die Aufwandszeile trägt dessen Nummer, Betrag und Vorsteuer wie ohne Konto.
- Leeres Konto: Buchung exakt wie heute, kein bestehender Test ändert sich.
- Ablehnung mit Klartext: Konto einer fremden Kategorie, archiviertes Konto, Konto aus einem anderen Kontenrahmen, Konto an einer Einnahme.
- Kleinunternehmer: unverändert, die Ausgabe trägt ohnehin keine Vorsteuer.
- EÜR und Voranmeldung: gleiche Werte mit und ohne eigenes Konto, weil die Kategorie dieselbe bleibt.
- Rotbeweis: ein Test, der auf dem heutigen Stand rot läuft, weil dort die Kategorienummer gebucht wird.

## Abnahme

- `/root/work/haben-test.sh` auf dem Arbeitsbaum grün, dazu Typecheck, Biome und das Prüfskript für die Regeln.
- PR gegen `main`, Titel mit `(#270)` am Ende, Text mit „Umgesetzt #270". Der Issue geht erst zu, wenn das in einem Release ist.
- Doku: ein Absatz in `docs/bank.md` beim direkten Buchen, dass ein eigenes Konto wählbar ist und was es ändert und was nicht.

## Was dieser Schritt nicht macht

- Keine eigenen Konten für Einnahmen, das ist Stufe 2 und liegt in #1281.
- Keine Kostenstellen, das ist #313.
- Kein Umhängen einer bestehenden Buchung auf ein anderes eigenes Konto; dafür bleibt Storno und Neuerfassung.

_Erzeugt mit Hermes Agent, unter KI-Unterstützung._
