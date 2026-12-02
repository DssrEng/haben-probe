# Plan: #270 Teil 3b — im Bankabgleich direkt auf ein eigenes Aufwandskonto buchen

Umgesetzt mit #2395 auf dem Branch dieses Pull Requests. Der Plan steht hier, damit die Entscheidungen und die Stolpersteine nachvollziehbar bleiben.

## Worum es geht

Issue #270 ist ein Wunsch von well100, Einzelunternehmer mit SKR03: eigene Sachkonten, damit nicht jede Ausgabe auf das eine Konto ihrer Kategorie muss. firsttris hat den Umfang geteilt, Teil 1 bis 3a sind gebaut und gemergt. Offen ist Teil 3b: im Bankabgleich eine Ausgabe ohne Beleg direkt auf ein eigenes Aufwandskonto buchen.

Daran hängt #313, die Kostenstellen. Solange eine Zahlung ohne Beleg nur die Kategorie kennt, fehlt sie in einer Auswertung, die auf das eigene Konto sieht.

## Was heute dasteht

- `own_accounts` mit Kontenrahmen, Nummer, Name, `parent_category`, Archiv und den Prüfungen beim Anlegen: PR #695, gemergt am 12.11.
- `own_account_id` an `documents` und `document_splits`, die Belegbuchung nimmt die Kontonummer: PR #794, 13.11. Muster: `apps/web/src/server/modules/belege/belegbuchung.ts`, `eigene.get(eine.ownAccountId)` geht als Kontoparameter in `documentPosting`.
- Oberfläche dazu, in den Einstellungen, am Beleg und in der Aufteilungszeile: PR #842, 15.11. Bausteine: `apps/web/src/components/EigenesKontoWahl.tsx` und `passendesKonto`.
- Direkt buchen auf eine Kategorie: PR #405, 08.11.

Die EÜR löst eigene Konten heute schon auf, über `parent_category` in `apps/web/src/server/modules/auswertungen/euer-journal-buchungen.ts` (`resolveOwnAccount`). Journal und Kontenblatt lesen die gebuchten `journal_lines`, nicht die Zuordnung.

## Der Ausgangsstand

Eine Direktbuchung kannte nur Kategorie und Steuersatz.

- Kern: `KategorieAngabe` und `kategoriePosting` in `packages/core/src/direkt-kategorie.ts` bauen die Ausgabezeile aus `EXPENSE_CATEGORIES[kategorie][kontenrahmen]` und `accounts.bank`.
- Server: `kategorieAngabeSchema` und `kategoriebuchung` in `apps/web/src/server/modules/bank/direkt-kategorie.ts`, dazu `Kategoriebuchung.target`.
- Gespeichert war an `allocations.category` und `allocations.tax_rate`; für ein eigenes Konto gab es dort kein Feld.
- Oberfläche: `KategorieWahl` in `apps/web/src/components/KategorieFelder.tsx`, zwei Felder.

## Entscheidungen

**Nur Konten mit der gewählten Kategorie als Eltern.** Es kommen eigene Aufwandskonten der Firma in Frage, deren `parent_category` die gewählte Ausgabekategorie ist und die nicht archiviert sind. Das ist doppelt abgesichert: `ownAccountNumberProblem` in `packages/core/src/own-accounts.ts` verlangt beim Anlegen schon dieselbe Kontenklasse wie das Kategoriekonto, und die EÜR folgt `parent_category`. Ein Konto aus einer fremden Kategorie würde die gebuchte Nummer gegen die aus der Zuordnung gelesene Kategorie drehen.

**Das Konto ersetzt nur die Kontonummer.** `kategorieText` bleibt an der Kategorie, die EÜR folgt `parent_category`. Für Ausgaben kommt die Vorsteuer aus dem Journal (`vat-journal.ts`, `kennzahlenAusJournal`) und aus `vorsteuerAusBelegen`, nicht aus `allocations.category`; das liest nur `umsatz-quellen-ohne-rechnung.ts` und nur für Einnahmen. Weil die Steuerzeile ihren Steuerschlüssel behält, ändert sich dort nichts. Neu ist, dass die Kontonummer in Journal, Umsatzliste, Buchungsvorschau und Gegenzeile erscheint.

**Kein stilles Zurückfallen, an keiner Stelle.** Zeigt die Zuordnung auf ein Konto, das nicht mehr passt, gibt es einen Klartextfehler. Ein `ownAccountId` an einer Aufladung wird abgelehnt, nicht ignoriert. Ist das Konto eines gelernten Vorschlags inzwischen archiviert, fällt der **ganze Vorschlag** weg, statt auf das Kategoriekonto zurückzufallen. `duplizieren.ts` Zeile 94 setzt an dieser Stelle `null`, und genau dieser Rückfall soll hier nicht passieren.

**Leer heißt Konto der Kategorie, und zwar überall derselbe Ausdruck.** In der Oberfläche bleibt das Feld optional und wird als leere Zeichenkette geführt; an der Grenze zum Server wird `""` zu `undefined` normalisiert, bevor das Zod-Schema prüft. Sonst lehnt `z.uuid()` jede gewöhnliche Kategoriebuchung ab, im Dialog wie im Split.

**Rückwärts verträglich.** Die Spalte ist bei allen bestehenden Zuordnungen leer, sie buchen wie heute. Keine Rückfüllung, kein bestehender Wert ändert sich.

**Gelernte Vorschläge tragen das Konto mit, auch im Sammelweg.** Die Historie entsteht bei jeder Abfrage aus `allocations` (`learned-suggestions.ts` Zeile 22ff, gruppiert über Art, Kategorie und Steuersatz). Kommt das Konto in die Gruppierung, muss es auf beiden Wegen ankommen: im Dialog und in `bestaetigungFuer` (`umsatzauswahl.ts` Zeile 65ff) für „… bestätigen“. **Die ID braucht dafür eine Heimat in der Angabe selbst**, sonst geht sie unterwegs verloren: `KategorieAngabe.ownAccount` bekommt `id` als erstes Feld. Aufgelöst wird die ID dort, wo Datenbankzugriff ist, also in `learned-suggestions.ts` beziehungsweise der Serverfunktion, nicht im Kern.

**Auch die Aufteilung bekommt das Konto.** Split-Teile teilen `kategorieAngabeSchema` und laufen durch dieselbe `kategoriebuchung`; zwei Wege für dieselbe Zeile mit unterschiedlich starken Möglichkeiten wären eine Falle.

## Schritte

Die Reihenfolge ist die Baureihenfolge: Spalte vor Schreiben, Serverdaten vor Oberfläche.

1. **Schema und Migration.** Neue Spalte `allocations.own_account_id uuid` mit Fremdschlüssel auf `own_accounts.id`, ohne Kaskade, Migration über `db:generate`. Der CHECK `allocations_kategorie` (`schema.ts` um Zeile 3417, aus `drizzle/0288`) wird **ergänzt**, nicht ersetzt: die heutige Bedingung bleibt, dazu kommt `and (own_account_id is null or kind = 'kategorie')`. Kein Siegelschritt: `haben_columns` liest `pg_attribute` dynamisch, neue Siegel nehmen die Spalte von selbst mit, alte behalten ihre Liste (Präzedenz `documents`/`document_splits` in `drizzle/0220`). Ohne diese Spalte kann kein späterer Schritt sie schreiben, auch der Rotbeweis nicht.
2. **Kern, `packages/core/src/direkt-kategorie.ts`.** `KategorieAngabe` bekommt `ownAccount?: { id: string; account: string; parentCategory: string; name: string } | null`, mit der ID als Heimat für den Vorschlagsweg. `kategoriePosting` setzt in der Ausgabezeile `angabe.ownAccount.account` statt der Kategorienummer. `kategorieFehler` lehnt ein eigenes Konto an einer Einnahme ab. Dass `kategorieFehler` unverändert bleibt, gilt nur für die Steuerprüfung, nicht für diese neue Bedingung.
3. **Anzeige im Kern.** `kategorieAnzeige` (Zeile 183) und `kategorieVorschlag` (Zeile 209) nehmen die aufgelöste Nummer und den Namen, damit die Vorschau nicht das Kategoriekonto und keine nackte Nummer zeigt. `ACCOUNT_NAMES` kennt eigene Konten nicht, deshalb kommt der Name mit.
4. **Prüfung wiederverwenden.** `ownAccountAssignmentProblem` aus `apps/web/src/server/modules/eigene-konten/own-accounts.ts` Zeile 173 aufrufen. Sie liegt im Server, nicht im Kern, und prüft Kontenrahmen, Elternkategorie und Archivstand an einer Stelle.
5. **Server, `direkt-kategorie.ts`.** `kategorieAngabeSchema` bekommt `ownAccountId: z.uuid().nullish()`, mit Normalisierung von `""` auf `undefined` an der Grenze. `kategoriebuchung` lädt das Konto, prüft über Schritt 4 und reicht ID, Nummer, Elternkategorie und Namen weiter. **`Kategoriebuchung.target` trägt `ownAccountId`**, sonst schreibt die Zuordnung das Feld nie.
6. **Zuordnungsziel.** `Zuordnungsziel` in `apps/web/src/server/modules/bank/payment-booking.ts` Zeile 84 zählt seine Felder einzeln auf und wird in `insertAllocation` gespreizt. Ohne das Feld dort prüft der Typecheck die Spalte nicht, und sie füllt sich erst zur Laufzeit.
7. **Aufladung ausschließen.** Die Ablehnung gehört in `aufladungBuchung` auf den rohen Wert, vor dem Cast auf `KategorieAngabe` (`server/direkt-kategorie.ts` Zeile 74). `aufladungFehler` im Kern sieht nur die aufgelöste Angabe, und der Aufladungspfad löst gar kein Konto auf. Zusätzlich leert `aufladungWahl` in `KategorieFelder.tsx` Zeile 118 das Feld beim Wechsel der Art.
8. **Gegenzeile.** `reverseOne` in `apps/web/src/server/modules/bank/allocation-reversal.ts` Zeile 137ff listet die Felder einzeln auf und kopiert `own_account_id`. Ohne das dreht der Storno zwar die Journalzeilen richtig, zeigt aber weiter das Kategoriekonto.
9. **Löschschutz.** `deleteOwnAccount` in `apps/web/src/server/modules/eigene-konten/own-accounts.ts` prüft heute schon `documents`, `document_splits` und `imJournalGebucht` (Zeile 228). Neu dazu kommt `allocations`, damit auch eine Zuordnung ohne Journalzeile, etwa nach einer Aufhebung, den Weg über das Archiv nimmt. Der Test muss diesen neuen Zweig treffen, sonst belegt er nichts: ein Konto, das nur noch in einer aufgehobenen Zuordnung steht.
10. **Lesestellen.** `transaction-allocations.ts` liest heute nur `allocations`; Nummer und Name des eigenen Kontos liegen in `own_accounts`, die Abfrage braucht also einen Join. Betroffen sind `kategorieLabel` (Zeile 33 und 60) und die Anzeige in `-bank-daten.ts` Zeile 52. `umsatz-quellen-ohne-rechnung.ts` bleibt, es liest nur Einnahmen.
11. **Gelernte Vorschläge.** `learned-suggestions.ts` nimmt `a.own_account_id` in Auswahl und Gruppierung auf und löst es dort auf, weil nur diese Stelle Datenbankzugriff hat; `matching-direkt.ts` trägt die aufgelöste Angabe weiter, `bestaetigungFuer` in `umsatzauswahl.ts` übernimmt sie in die fertige Buchung. Ein Vorschlag, dessen Konto archiviert ist, fällt ganz heraus.
12. **Server-Funktion `getBankOverview`** in `apps/web/src/server/functions/bank.ts`: die eigenen Konten der Firma mitgeben, wie `documents.ts` es mit `ownAccountsOverview()` schon tut. Muss vor der Oberfläche stehen, sonst fehlen die Daten.
13. **Oberfläche.** `KategorieOptionen` in `KategorieFelder.tsx` bekommt die Liste der eigenen Konten; gebaut wird sie an einer Stelle (`bank.tsx` Zeile 297), gelesen an zwei (`-bank-zuordnung.tsx` Zeile 185, `-bank-aufteilen.tsx` Zeile 321), beide ziehen mit. `KategorieWahl` bekommt `ownAccountId?: string`, weggelassen heißt Konto der Kategorie; damit bleiben die vorhandenen Literale in `KategorieFelder.test.ts` gültig. `DirektKategorieFelder` zeigt bei Ausgaben die vorhandene `EigenesKontoWahl`. Der Kategoriewechsel (`KategorieFelder.tsx` Zeile 77ff) baut die Wahl heute neu und verlöre das Feld, dort `passendesKonto` einsetzen. `BuchungsVorschlag.tsx` **und `DirektVorschlag.ts` Zeile 13** bekommen die aufgelösten Werte statt der ID: `DirektVorschlag` ist der zweite Aufrufer von `kategorieAnzeige` und würde sonst entweder brechen oder weiter das Kategoriekonto zeigen. Der Aufteilen-Dialog bekommt dieselbe Auswahl.
14. **Doku.** `docs/bank.md` Zeile 467 sagt heute „Konto der Kategorie“ und Zeile 445 beschreibt die gelernten Vorschläge; beides nachziehen.

## Tests

- SKR03 und SKR04, Ausgabe mit eigenem Konto: die Aufwandszeile trägt dessen Nummer, Betrag und Vorsteuer wie ohne Konto.
- Leeres Konto: Buchung exakt wie heute, kein bestehender Test ändert sich. Dazu ein Test, der eine leere Zeichenkette durch die Grenze schickt, damit die Normalisierung nicht wieder herausfällt.
- Die Zuordnung trägt `own_account_id` nach dem Buchen, und der Storno kopiert es.
- Ablehnung mit Klartext: fremde Kategorie, archiviertes Konto, fremder Kontenrahmen, Konto an einer Einnahme, Konto an einer Aufladung.
- EÜR und Voranmeldung: gleiche Werte mit und ohne Konto.
- Aufteilung: ein Teil mit eigenem Konto bucht und storniert richtig.
- Gelernte Vorschläge: der Sammelweg bucht dasselbe Konto wie der Dialog, ein archiviertes Konto fällt heraus.
- Löschen eines verwendeten Kontos: Klartext statt Fremdschlüsselfehler.
- Rotbeweis: ein Test, der auf dem heutigen Stand rot läuft, weil dort die Kategorienummer gebucht wird.

## Abnahme

- Die Testbefehle aus `docs/entwicklung.md` auf dem Arbeitsbaum grün, dazu Typecheck, Biome und `scripts/pr-regeln`.
- PR gegen `main`, Titel mit `(#270)` am Ende, Text mit „Umgesetzt #270“. Der Issue geht erst zu, wenn das in einem Release ist.

## Was dieser Schritt nicht macht

- Keine eigenen Konten für Einnahmen, das ist Stufe 2 und liegt in #1281.
- Keine Kostenstellen, das ist #313. Eine Aufladung eines Guthabens trägt in diesem Schritt kein eigenes Aufwandskonto und bleibt bei dem ihrer Kategorie. Ob sie eines bekommen soll, ist eine eigene Frage und nicht Teil von #313.
- Kein Umhängen einer bestehenden Buchung auf ein anderes eigenes Konto; dafür bleibt Storno und Neuerfassung.

_Erzeugt mit Hermes Agent, unter KI-Unterstützung._
