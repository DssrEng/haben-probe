# Plan: #270 Teil 3b — im Bankabgleich direkt auf ein eigenes Aufwandskonto buchen

Entwurf, zur Prüfung. Umgesetzt ist hier noch nichts.

## Worum es geht

Issue #270 ist ein Wunsch von well100, Einzelunternehmer mit SKR03: eigene Sachkonten, damit nicht jede Ausgabe auf das eine Konto ihrer Kategorie muss. firsttris hat den Umfang geteilt, Teil 1 bis 3a sind gebaut und gemergt. Offen ist Teil 3b: im Bankabgleich eine Ausgabe ohne Beleg direkt auf ein eigenes Aufwandskonto buchen.

Daran hängt #313, die Kostenstellen. Solange eine Zahlung ohne Beleg nur die Kategorie kennt, fehlt sie in einer Auswertung, die auf das eigene Konto sieht.

## Was heute dasteht

- `own_accounts` mit Kontenrahmen, Nummer, Name, `parent_category`, Archiv und den Prüfungen beim Anlegen: PR #695, gemergt am 12.11.
- `own_account_id` an `documents` und `document_splits`, die Belegbuchung nimmt die Kontonummer: PR #794, 13.11. Muster: `apps/web/src/server/modules/belege/belegbuchung.ts`, `eigene.get(eine.ownAccountId)` geht als Kontoparameter in `documentPosting`.
- Oberfläche dazu, in den Einstellungen, am Beleg und in der Aufteilungszeile: PR #842, 15.11. Bausteine: `apps/web/src/components/EigenesKontoWahl.tsx` und `passendesKonto`.
- Direkt buchen auf eine Kategorie: PR #405, 08.11.

Die EÜR löst eigene Konten heute schon auf, über `parent_category` in `apps/web/src/server/modules/auswertungen/euer-journal-buchungen.ts` (`resolveOwnAccount`). Journal und Kontenblatt lesen die gebuchten `journal_lines`, nicht die Zuordnung.

## Was fehlt

Eine Direktbuchung kennt nur Kategorie und Steuersatz.

- Kern: `KategorieAngabe` in `packages/core/src/direkt-kategorie.ts` Zeile 52, `kategoriePosting` Zeile 120 baut die Ausgabezeile aus `EXPENSE_CATEGORIES[kategorie][kontenrahmen]` und `accounts.bank`.
- Server: `kategorieAngabeSchema` in `apps/web/src/server/modules/bank/direkt-kategorie.ts` Zeile 28, `kategoriebuchung` Zeile 40, `Kategoriebuchung.target` Zeile 36.
- Gespeichert wird an `allocations.category` und `allocations.tax_rate`; für ein eigenes Konto gibt es dort kein Feld.
- Oberfläche: `KategorieWahl` in `apps/web/src/components/KategorieFelder.tsx` Zeile 8, zwei Felder.

## Entscheidungen

**Nur Konten mit der gewählten Kategorie als Eltern.** Es kommen eigene Aufwandskonten der Firma in Frage, deren `parent_category` die gewählte Ausgabekategorie ist und die nicht archiviert sind. Das ist doppelt abgesichert: `ownAccountNumberProblem` in `packages/core/src/own-accounts.ts` verlangt beim Anlegen schon dieselbe Kontenklasse wie das Kategoriekonto, und die EÜR folgt `parent_category`. Ein Konto aus einer fremden Kategorie würde die gebuchte Nummer gegen die aus der Zuordnung gelesene Kategorie drehen. Dieselbe Regel gilt in `EigenesKontoWahl` und `passendesKonto`.

**Das Konto ersetzt nur die Kontonummer.** `kategorieText` bleibt an der Kategorie, die Voranmeldung liest weiter `allocations.category` und `allocations.tax_rate`, die EÜR folgt `parent_category`. Neu ist, dass die Kontonummer in Journal, Umsatzliste, Buchungsvorschau und Gegenzeile erscheint.

**Kein stilles Zurückfallen, an keiner Stelle.** Zeigt die Zuordnung auf ein Konto, das nicht mehr passt, gibt es einen Klartextfehler. Ein `ownAccountId` an einer Aufladung wird abgelehnt, nicht ignoriert, auch wenn beide Arten dasselbe Schema teilen.

**Rückwärts verträglich.** Das Feld ist bei allen bestehenden Zuordnungen leer, sie buchen wie heute. Keine Rückfüllung.

**Gelernte Vorschläge tragen das Konto mit.** Die Historie entsteht bei jeder Abfrage aus `allocations` (`learned-suggestions.ts` Zeile 22ff, gruppiert über Art, Kategorie und Steuersatz). Ein wiederkehrender Umsatz soll nicht stillschweigend wieder aufs Kategoriekonto gehen. Das Konto kommt in die Gruppierung, ohne neues Gedächtnis.

**Auch die Aufteilung bekommt das Konto.** Split-Teile laufen durch dieselbe `kategoriebuchung`; zwei Wege für dieselbe Zeile mit unterschiedlich starken Möglichkeiten wären eine Falle.

## Schritte

1. **Kern, `packages/core/src/direkt-kategorie.ts`.** `KategorieAngabe` bekommt `ownAccount?: { account: string; parentCategory: string; name: string } | null`. `kategoriePosting` setzt in der Ausgabezeile `angabe.ownAccount.account` statt der Kategorienummer. `kategorieFehler` lehnt ein eigenes Konto an einer Einnahme ab. Dass `kategorieFehler` unverändert bleibt, gilt nur für die Steuerprüfung, nicht für diese neue Bedingung.
2. **Anzeige im Kern.** `kategorieAnzeige` (Zeile 183) und `kategorieVorschlag` (Zeile 209) nehmen die aufgelöste Nummer und den Namen, damit die Vorschau nicht das Kategoriekonto und keine nackte Nummer zeigt. `ACCOUNT_NAMES` kennt eigene Konten nicht, deshalb kommt der Name mit.
3. **Prüfung wiederverwenden.** Statt einer zweiten Regel im Server `ownAccountAssignmentProblem(q, ownAccountId, category)` aus `packages/core/src/own-accounts.ts` aufrufen. Sie prüft Kontenrahmen, Elternkategorie und Archivstand an einer Stelle.
4. **Server, `direkt-kategorie.ts`.** `kategorieAngabeSchema` bekommt `ownAccountId: z.uuid().nullish()`. `kategoriebuchung` lädt das Konto, prüft über Schritt 3 und reicht Nummer, Elternkategorie und Namen weiter. **`Kategoriebuchung.target` trägt `ownAccountId`**, sonst schreibt die Zuordnung das Feld nie und es bliebe still NULL, ohne Fehler und ohne roten Test.
5. **Aufladung ausschließen.** `aufladungFehler` und `aufladungBuchung` lehnen ein gesetztes `ownAccountId` mit Klartext ab. `aufladungWahl` in `KategorieFelder.tsx` Zeile 118 leert das Feld beim Wechsel der Art, damit nichts stehen bleibt.
6. **Gegenzeile.** `reverseOne` in `apps/web/src/server/modules/bank/allocation-reversal.ts` Zeile 137ff kopiert `own_account_id`. Ohne das dreht der Storno zwar die Journalzeilen richtig, zeigt aber weiter das Kategoriekonto.
7. **Schema und Migration.** Neue Spalte `allocations.own_account_id uuid` mit Fremdschlüssel auf `own_accounts.id`, ohne Kaskade, Migration über `db:generate`. Der CHECK `allocations_kategorie` (`schema.ts` um Zeile 3417, aus `drizzle/0288`) wird erweitert zu `own_account_id is null or kind = 'kategorie'`. Kein Siegelschritt: `haben_columns` liest `pg_attribute` dynamisch, neue Siegel nehmen die Spalte von selbst mit, alte behalten ihre Liste (Präzedenz `documents`/`document_splits` in `drizzle/0220`).
8. **Löschschutz.** `deleteOwnAccount` in `apps/web/src/server/modules/eigene-konten/own-accounts.ts` prüft heute nur `documents` und `document_splits`. Kommt `allocations` dazu, sonst gibt es beim Löschen einen rohen Fremdschlüsselfehler statt „nur archivieren“.
9. **Lesestellen.** `transaction-allocations.ts` Zeile 33 und 60 (`kategorieLabel`) und die Anzeige in `-bank-daten.ts` Zeile 52 zeigen künftig die Nummer des eigenen Kontos. `umsatz-quellen-ohne-rechnung.ts` bleibt, es liest nur Einnahmen.
10. **Gelernte Vorschläge.** `learned-suggestions.ts` nimmt `a.own_account_id` in Auswahl und Gruppierung auf, damit der Vorschlag das Konto kennt.
11. **Oberfläche.** `KategorieWahl` bekommt `ownAccountId: string` mit leerem Standard, sonst brechen `kategorieWahlFuer` (Zeile 23), der Kategoriewechsel (`KategorieFelder.tsx` Zeile 77ff, der heute `{ kategorie, steuersatz }` neu baut und dabei das Feld verlöre), `-bank-aufteilen.tsx` Zeile 239 und `aufladungWahl`. Beim Kategoriewechsel fällt ein nicht mehr passendes Konto über `passendesKonto` auf leer zurück. `BuchungsVorschlag.tsx` bekommt die aufgelösten Werte statt der ID. Der Aufteilen-Dialog bekommt dieselbe Auswahl.
12. **Server-Funktion `getBankOverview`** in `apps/web/src/server/functions/bank.ts`: die eigenen Konten der Firma mitgeben, wie `documents.ts` es mit `ownAccountsOverview()` schon tut.
13. **Doku.** `docs/bank.md` Zeile 467 sagt heute „Konto der Kategorie“ und Zeile 445 beschreibt die gelernten Vorschläge; beides nachziehen.

## Tests

- SKR03 und SKR04, Ausgabe mit eigenem Konto: die Aufwandszeile trägt dessen Nummer, Betrag und Vorsteuer wie ohne Konto.
- Leeres Konto: Buchung exakt wie heute, kein bestehender Test ändert sich.
- Die Zuordnung trägt `own_account_id` nach dem Buchen, und der Storno kopiert es.
- Ablehnung mit Klartext: fremde Kategorie, archiviertes Konto, fremder Kontenrahmen, Konto an einer Einnahme, Konto an einer Aufladung.
- EÜR und Voranmeldung: gleiche Werte mit und ohne Konto.
- Aufteilung: ein Teil mit eigenem Konto bucht und storniert richtig.
- Löschen eines verwendeten Kontos: Klartext statt Fremdschlüsselfehler.
- Rotbeweis: ein Test, der auf dem heutigen Stand rot läuft, weil dort die Kategorienummer gebucht wird.

## Abnahme

- `/root/work/haben-test.sh` auf dem Arbeitsbaum grün, dazu Typecheck, Biome und `scripts/pr-regeln`.
- PR gegen `main`, Titel mit `(#270)` am Ende, Text mit „Umgesetzt #270“. Der Issue geht erst zu, wenn das in einem Release ist.

## Was dieser Schritt nicht macht

- Keine eigenen Konten für Einnahmen, das ist Stufe 2 und liegt in #1281.
- Keine Kostenstellen, das ist #313. Solange eine Aufladung eines Guthabens kein eigenes Konto trägt, zählt sie in einer Kostenstellen-Auswertung nicht mit.
- Kein Umhängen einer bestehenden Buchung auf ein anderes eigenes Konto; dafür bleibt Storno und Neuerfassung.

_Erzeugt mit Hermes Agent, unter KI-Unterstützung._
