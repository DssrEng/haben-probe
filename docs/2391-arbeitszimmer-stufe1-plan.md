---
description: Stufe 1 aus #2391: das Arbeitszimmer als Ausgabekategorie, die Jahrespauschale und die Übernahme nach E6003101.
---
# #2391 Stufe 1: Arbeitszimmer in der Anlage EÜR

## Stand am 10. Dezember 2026

**Gebaut und grün, nicht gemergt.** Alle sieben Schritte der Reihenfolge sind umgesetzt; was fehlt, ist das Review von firsttris und danach der Merge.

- Kopf `e6682c220`, 34 Commits. CI auf diesem Kopf: 23 Jobs `pass`, 7 `skipping`, 0 rot.
- `main` ist am 10.12. eingeholt worden (`31ecbef86`, Basis `main` = `12a208a0a`). Drei Konflikte, alle inhaltlich entschieden: Kommentar-Umbruch in `ebilanz.ts` (Fassung von `main`), `kontenplan-steckbrief.test.ts` (beide Seiten behalten: `geschenkeNichtAbziehbar` aus `main`, `arbeitszimmer` aus dem Zweig), Kommentar in `e2e/belege-steuern-belege.spec.ts`.
- Der Merge hat zwei Folgen aufgedeckt, die auf dem alten Kopf unsichtbar waren: die Formatierung der Konfliktauflösung (`6b75a3dbe`), `ebilanz.ts` mit 401 Zeilen über der Dateigröße (Kategorien nach `packages/core/src/ebilanz-kategorien.ts`, `c87eda2cf`, jetzt 337 Zeilen) und die Kategoriezählung im E2E-Test, die mit #2474 auf 40 steht (`e6682c220`).
- **Nicht gebaut: Baustein 8** (Anteil am Beleg). Siehe dort.
- **Offen vor dem Merge:** Review; und `main` ist seit dem Merge erneut weitergelaufen (Stand 10.12. 16:20: `e2b14c89f`, vier Commits mehr). Vor dem Merge `main` noch einmal einholen und die CI auf dem neuen Kopf laufen lassen, nicht auf `e6682c220`.

Nach diesem PR, in dieser Reihenfolge: **#2853** (Flächenrechner fürs Arbeitszimmer, gestapelt auf `e6682c220` gebaut, Entwurf im Fork), dann **#2812** und **#2816** (Dauerbeleg-Formular, Fläche und Kategorie je Position), dann Baustein 8 als eigener Schnitt. Stufe 2 (Rechner mit Flächenanteil, PDF) bleibt wie zugesagt liegen.

## Ausgangslage, im Code geprüft

Drei Befunde, alle gegen `origin/main` (`4f5a28e98`, ein Commit nach `v0.18.0` = `3d3f0c376`) — **das ist der Planstand vom 9. Dezember**; der Zweig steht seit dem Merge vom 10.12. auf `main` = `12a208a0a`, und `main` ist weiter weitergelaufen. Die Zeilenangaben in diesem Dokument beziehen sich auf `4f5a28e98`; wo sie inzwischen abweichen, ist es an der Stelle vermerkt (`$konto.tsx` unten ist ein Beispiel). Für den gebauten Stand gilt der Abschnitt oben, nicht die Zeilennummern:

1. **Es gibt keine Kategorie für das häusliche Arbeitszimmer.** `kontenplan.ts:235` führt Raumkosten nur unter `miete` („Miete für Geschäftsräume", SKR03 4210, SKR04 6310). Wer den Arbeitszimmer-Anteil bucht, landet dort oder unter „Sonstiger Aufwand"; in beiden Fällen stimmt die Zuordnung in der Auswertung nicht.
2. **Das Konto gibt es, es ist aber historisch von der Tagespauschale belegt.** `kontenaenderungen.ts:47-54` führt für den Zweck „Homeoffice-Tagespauschale" `SKR03 { heute: "4287", frueher: { konto: "4288", name: "Aufwendungen für ein häusliches Arbeitszimmer (abziehbarer Anteil)" } }` und `SKR04 { heute: "6347", frueher: { konto: "6348" } }`, jeweils mit `bisJahr: 2024` und `nurHerkunft: "pauschale"`. 4288 ist also das Konto des häuslichen Arbeitszimmers, auf das bis 2024 die Tagespauschale gebucht wurde; seit 2025 steht die Tagespauschale auf 4287 (`pauschalen.ts:104-107`). Andere Buchungen auf 4288 bleiben Arbeitszimmer, das sagt `pauschalen.ts:123-129` ausdrücklich.
3. **Die EÜR-Zeile ist ab 2024 tot.** `euer-erklaerung.ts:165-170` schreibt für `year >= 2024` die Tagespauschale nach `Tagespauschale_1` / `E6006405`; `E6003101` (Arbeitszimmer, abziehbar) bekommt für 2024 und später keinen Wert. Deshalb muss der Arbeitszimmer-Betrag heute von Hand in Mein ELSTER nachgetragen werden.

Was es nicht gibt: keine Erfassung tatsächlicher Arbeitszimmerkosten in der Anlage N, entgegen dem Issue-Text. `packages/core/src/arbeitnehmer.ts` existiert nicht. Die Tagespauschale steckt in `packages/core/src/pauschalen.ts:38` (`homeofficeSatz`, pro Tag und Höchstzahl Tage).

## Zuschnitt

Stufe 1, wie am 7. Dezember zugesagt und von firsttris bestätigt:

- Eine Kategorie „Häusliches Arbeitszimmer (abziehbarer Anteil)" auf SKR03 4288 und SKR04 6348.
- Die Jahrespauschale 1.260 € nach § 4 Abs. 5 Satz 1 Nr. 6b EStG, um 105 € je vollem Kalendermonat gekürzt, in dem die Voraussetzungen des Satzes 2 (Mittelpunkt der gesamten betrieblichen Tätigkeit) nicht vorliegen, nie negativ.
- Die Jahrespauschale als fünfte `PauschaleArt`, mit eigener Herkunft für die Buchung.
- Übernahme der gebuchten Kosten und der Pauschale nach `E6003101`, für 2023 und später.
- Hinweis in der Jahresauswertung, wenn im selben Jahr Tagespauschale und Arbeitszimmer gebucht sind, und Herausnahme des ausgeschlossenen Betrags aus der Summe.

Nicht in Stufe 1: Rechner für Flächen- und Nutzungsanteil, Aufstellung als PDF, Gebäude-AfA bei Eigentum, gemeinsame Erfassung mit der Anlage N. Das bleibt Stufe 2, wie firsttris am 2. Dezember zugesagt hat.

## Bausteine

### 1. Kategorie

`kontenplan.ts:228-288`, neuer Eintrag neben `miete`:

```
arbeitszimmer: { label: "Häusliches Arbeitszimmer (abziehbarer Anteil)", SKR03: "4288", SKR04: "6348", nicht: ["direkt", "eigenesKonto"] }
```

`direkt` ausgeschlossen, weil der Anteil aus einem Beleg über den Gesamtbetrag entsteht. Die Jahrespauschale ist die Ausnahme: Sie kommt über die fünfte `PauschaleArt` aus Baustein 2 und nicht über die Regel für Belege. `eigenesKonto` ausgeschlossen, weil 4288 und 6348 die einzigen DATEV-Konten für diesen Zweck sind und ein eigenes Konto die gebuchten Beträge aus der Auswertung der Kategorie herausnehmen würde; ein Konto, das die Kategorie nicht kennt, findet `euerZuordnung` nicht. Begründung in `docs/adr/arbeitszimmer-eine-kategorie.md`.

Der Kontenrahmen-Wechsel ist gedeckt: `kontenrahmen-wechsel.test.ts:45-51` läuft über alle `EXPENSE_CATEGORY_KEYS` in beide Richtungen. 4288/6348 steht zusätzlich in der Pauschalen-Probe (`:57`).

Eine neue Kategorie macht `Aufwandskategorie` größer, weil sich der Typ aus dem Steckbrief ableitet (`kontenplan.ts:327-329`). Zwei Stellen im Baum zählen die Kategorien auf und brechen dadurch, beide gehören in diesen Schritt:

- `packages/core/src/ebilanz.ts:40`: `Record<Exclude<Aufwandskategorie, "hardware">, string>` verlangt eine E-Bilanz-Position. Stufe 1 bucht `otherCost.otherOrdinary`, nicht `leaseFix.other`: Der Pfad für Miete steht für „Miete für unbewegliche Wirtschaftsgüter an Dritte", und die Jahrespauschale hat keinen Vermieter — bei Eigentum sind die ersetzten Aufwendungen AfA und Schuldzinsen. DATEV ordnet die Nachbarkonten 4287 (Tagespauschale) und 4280 (Sonstige Raumkosten) ebenfalls `otherOrdinary` zu. Die Position ist ein Blatt in 6.9 und 6.10 (Pflichtgrad R) im Teilbaum `sonstigeAufwendungen`; die alten Prüfer-Notizen, die `leaseFix.other` als Deckung lasen, waren falsch. Bei Überlassung durch den Gesellschafter wäre es `${OC}.leaseFix.shareholders` — das deckt Stufe 1 nicht ab. Die AfA bei Eigentum ist Stufe 2; ihr Blatt heißt `is.netIncome.regular.operatingTC.deprAmort.fixAss.tan.buildings` (so steht es in `taxonomie-6-10.json`), `depreciation` gibt es in der Taxonomie nicht. Ohne den Eintrag übersetzt das Paket nicht.
- `apps/web/src/components/KategorieGruppen.ts:9-23`: `KategorieGruppen.test.ts:7-10` verlangt jede Kategorie in genau einer Gruppe. `arbeitszimmer` kommt in die Gruppe „Räume und Ausstattung", wo `miete` und `reparatur` stehen; das ist auch die Kontengruppe 42xx des Kontenrahmens.

Derselbe Schritt braucht den Eintrag in `EUER_CATEGORY_FIELDS` (`annual.ts:233-274`). Der Typ ist `Record<Aufwandskategorie, EuerFigureKey>`; ohne `arbeitszimmer: "arbeitszimmer"` übersetzt der Zwischenstand nicht. Das gehört hierher und nicht in Baustein 5.

### 2. Die Jahrespauschale als fünfte `PauschaleArt`

Entschieden am 9. Dezember nach einer eigenen Prüfung. Die fünfte Art ist der einzige Weg, der Storno, Liste, Audit und Abgleich ohne Neubau bekommt, und sie kostet entgegen der ersten Annahme **keine Migration**: `pauschalen.art` ist `text("art", { enum: [...] })` (`schema.ts:1066`), also ein TS-Enum auf einer `text`-Spalte; `0041_pauschalen.sql` legt sie ohne CHECK an, der Snapshot `0414_snapshot.json` führt sie ohne Enum-Liste. Dasselbe gilt für `journal_entries.source_type` (`schema.ts:2455`). Kein Schema-Diff, keine Migrationsnummer.

Der Gegensatz dazu, und der Grund für die eigene Herkunft: Eine Buchung auf 4288 mit der Herkunft `pauschale` wird beim Auswerten zu 4287 umgebogen (`heutigesKonto`, `kontenaenderungen.ts:124-126`, `gilt()` prüft `nurHerkunft: "pauschale"`), und 4287 ist `homeoffice`. Über `pauschaleArtDesKontos` landet sie in `pauschale:homeoffice` und über `PAUSCHALE_FIELDS` in `E6006405` statt in `E6003101`.

Änderungen:

- `PauschaleArt` (`packages/core/src/pauschalen.ts:15`) bekommt `arbeitszimmer`.
- `PAUSCHALE_LABEL` (`packages/core/src/pauschalen.ts:17`), `PAUSCHALE_KONTEN` (`:104`, `SKR03: 4288`, `SKR04: 6348`), `PAUSCHALE_FIELDS` (`annual.ts:280`, `arbeitszimmer: "arbeitszimmer"`), `BESCHREIBUNG_LABEL` (`-pauschalen-liste.tsx:27`). Die Einträge sind Pflicht, weil die Typen `Record<PauschaleArt, …>` sind; sie zählen die Arbeit auf, statt dass man sie erinnern muss.
- `pauschaleInputSchema` (`apps/web/src/server/modules/buchhaltung/pauschalen.ts:41`) bekommt einen fünften Zweig: `art: "arbeitszimmer"`, `jahr`, `monate` (1 bis 12), `description`. Ohne Tage und ohne Monat, weil die Pauschale einmal im Jahr gebucht wird.
- `prepare` (`apps/web/src/server/modules/buchhaltung/pauschalen.ts:114-186`) prüft: nur Einzelunternehmen (über `pauschalenBuecher`, `:189-193`), nur einmal je Jahr (die zweite Buchung ist der realistische Fehler, den eine Liste sehen muss), Monate 1 bis 12. `pauschalenBuecher` wird in `postEntry` (`:197`) und `postReversal` (`:215`) gerufen, nicht in `prepare`. So ist es gebaut worden: Die Vorschau (`prepare`) prüft die Monate und die Einmaligkeit, die Rechtsform prüft erst das Buchen. Wer die Rechtsform früher sehen will, zieht die Prüfung in `prepare` nach.
- `postEntry` (`:196-209`) setzt die Herkunft je Art: `pauschaleArbeitszimmer` für `arbeitszimmer`, weiter `pauschale` für die vier bestehenden. Das Konto kommt aus `PAUSCHALE_KONTEN`; für `arbeitszimmer` ist das 4288/6348.
- `postReversal` (`:214-239`, Zeile 230) setzt heute fest `sourceType: "pauschale"`. Es muss die Herkunft der aufgehobenen Buchung übernehmen, sonst trägt die Gegenbuchung `pauschale`, wird zu 4287 umgebogen und mindert in `E6006405` die Tagespauschale, während der Ursprung in `E6003101` stehen bleibt.
- `listPauschalen` (`apps/web/src/server/modules/buchhaltung/pauschalen.ts:283-305`) summiert heute in ein Objektliteral mit vier Schlüsseln (`:299`), und die Seite rechnet die Summe aus vier Summanden (`pauschalen.tsx:44`) und zeigt vier Kacheln (`:71-86`). Die neue Art fällt dort still heraus, ohne Typfehler, weil `listPauschalen` keinen Rückgabetyp hat. Deshalb: `totals: Record<PauschaleArt, Cents>` über `Object.fromEntries(Object.keys(PAUSCHALE_KONTEN).map(...))` statt Literal (`PAUSCHALE_ARTEN` gibt es im Baum nicht, es wäre eine zweite Liste neben `PAUSCHALE_KONTEN`), die Summe über `Object.values(totals)`, und die Kacheln über eine Liste statt vier fester Blöcke. Dann erzwingt der Typ die fünfte Art, und `bun run typecheck` meldet sie, statt sie zu verschweigen.
- Die Oberfläche: `ARTEN` (`pauschalen.tsx:26`) bekommt die fünfte Art; Summe (`:44`) und Kacheln (`:71-86`) stehen schon im Punkt darüber. Dazu drei Stellen, die kein `Record` erzwingt und die deshalb durchfallen, wenn man nur die Typen abarbeitet:
  - Die Seite rendert **je Art ein eigenes Formular** (`pauschalen.tsx:105-122`): `{art === "homeoffice" && <HomeofficeForm/>}`, `{art === "fahrt" && <FahrtForm/>}`, `{art === "verpflegung" && <VerpflegungForm/>}`, `{art === "entfernung" && <EntfernungTab/>}`. Ohne fünften Zweig ist „Arbeitszimmer" wählbar und darunter steht nichts; es fehlt jede Eingabe für Jahr und Monate. Das Formular ist der eigentliche Bau dieser Stufe.
  - `detailText` (`-pauschalen-liste.tsx:44-55`) kennt homeoffice, entfernung und fahrt; jede andere Art fällt in den Verpflegungszweig und rendert `REISETAG_LABEL[d.tag as Reisetag]`. Bei der neuen Art ist `d.tag` nicht gesetzt, also zeigen Liste (`:134`) und Storno-Dialog (`:37-40`) „undefined". Kein `tsc`-Fehler, weil die if-Kette nicht auf Vollständigkeit geprüft wird.
  - `pauschaleDatum` (`-pauschalen-liste.tsx:20-23`) kennt zwei Fälle: `monatlich` gibt Monat (und Jahr), sonst `formatDate`, also `dd.MM.yyyy`. Für die Jahresart braucht es einen dritten Zweig, der nur das Jahr ausgibt. `monatlich()` (`:18`) bleibt unverändert: Es kennt `homeoffice` und `entfernung` und gibt für die neue Art schon heute `false` zurück, eine Änderung dort bewirkte nichts.
  - `stornoFakten` (`:35-42`) beschriftet das Datum mit `monatlich(e.art) ? "Monat" : "Datum"`. Für die Jahresart muss dort „Jahr" stehen, sonst steht im Storno-Dialog „Datum" über einer Jahresangabe. Auch das erzwingt kein Typ.
- `EuerHerkunft` (`journal-euer.ts:68`) bekommt `"pauschaleArbeitszimmer"`, `sourceType` (`schema.ts:2455`) denselben Wert, und `herkunftVon` (`auswertungen/euer-journal-wirkung.ts:39-50`) bildet ihn ab. Ohne die letzte Zeile käme die Buchung als `sonst` an.
- Die Journal-Anzeige: `JOURNAL_SOURCE` (`Ledger.tsx:35-54`, `JournalSource = keyof`) und `SOURCE_LABELS` (`export-bookings.ts:18`, `Record<JournalSource, string>`) brauchen den Wert, sonst bricht `tsc`. Dazu die Linkzweige `-journal-tabelle.tsx:26` und `apps/web/src/routes/_app/konten/$konto.tsx` (am Plan-Kopf `:64-68`; auf dem heutigen `main` `:53-57`, weil main die Datei umgebaut hat): `"pauschale"` verlinkt auf `/pauschalen`, der neue Wert fällt sonst in den Text-Zweig und steht ohne Link da (er zeigt nicht auf `/bank`, der Zweig dort greift für andere Herkünfte — die Begründung ist der fehlende Link, nicht der falsche).

Was in `euerZuordnung` **nicht** passiert: keine eigene Verzweigung. `EuerZuordnung` ist `EuerLineKey | "ustZahlung" | "nichtAbziehbar"` (`journal-euer.ts:61`), und `EuerLineKey` kennt `ausgabe:${ExpenseCategory}` und `pauschale:${PauschaleArt}`, aber kein nacktes `arbeitszimmer`. Die richtige Zeile kommt über die Schleife `journal-euer.ts:149-152`: 4288 ist das Konto der Kategorie `arbeitszimmer`, also `ausgabe:arbeitszimmer`, und `annual.ts:294-297` bildet das über `EUER_CATEGORY_FIELDS` auf die Figur `arbeitszimmer` ab. Das gilt unabhängig von der Herkunft. Eine eigene Verzweigung wäre toter Code.

### 3. Umbiegung 4288: Richtung festhalten

Die Umbiegung bleibt, wie sie ist: `bisJahr: 2024`, `nurHerkunft: "pauschale"`. Beide Richtungen gehören in einen Test:

- `kontoImBuchungsjahr(kr, 4287, 2024, "pauschale")` = 4288. Eine neue Tagespauschale für 2024 und früher gehört auf 4288, nicht auf 4287 (`kontenaenderungen.test.ts:31-35`).
- `heutigesKonto(kr, 4288, "pauschale")` = 4287. Eine 4288-Pauschale wird in der Auswertung als 4287 gelesen.
- `heutigesKonto(kr, 4288, "manuell")` = 4288 und `heutigesKonto(kr, 4288, "pauschaleArbeitszimmer")` = 4288. Eine Herkunft `"beleg"` gibt es nicht: Eine Belegbuchung trägt `document` (`kontenaenderungen.test.ts:37`), und der Test an dieser Stelle nutzt `"manuell"` (`:136`). In der EÜR kommt beides als `sonst` an (`herkunftVon`, `euer-journal-wirkung.ts:39-50`).

### 4. EÜR-Zuordnung von 4288 und 6348

Heute liefert `euerZuordnung` für 4288 `null`, und `journal-euer.ts:212-213` überspringt die Zeile mit `continue`. Eine Buchung auf 4288 fehlt damit ganz in der EÜR; sie fällt nicht in `uebrige`. Der Rotbeweis in Baustein 1: eine Buchung auf 4288 aus einem Beleg (`sourceType: "document"`, in der EÜR also `sonst`) vor der Änderung nicht in der EÜR, danach als `ausgabe:arbeitszimmer` in `E6003101`.

`journal-euer.test.ts:281` prüft heute `euerZuordnung(kr, 4288) === null`. Der Test wird mit der neuen Kategorie rot, und das ist richtig so; der Plan nennt es hier, damit die Änderung nicht nach abgeschwächter Zusicherung aussieht.

`journal-euer.test.ts:264` läuft über `it.each(Object.keys(PAUSCHALE_KONTEN))` und bucht je Art auf deren Konto mit Herkunft `pauschale`, erwartet `pauschale:<art>`. Für `arbeitszimmer` auf 4288 gilt das nicht mehr: 4288 mit Herkunft `pauschale` ist homeoffice. Die Parameterisierung nimmt die neue Art aus, und ein eigener Fall prüft `4288 + pauschaleArbeitszimmer` auf `ausgabe:arbeitszimmer`. Das ist die Korrektur einer Annahme, die für die fünfte Art nicht mehr gilt, keine Abschwächung.

### 5. EÜR-Übernahme: die ganze Kette

Die Zeile im XML reicht nicht. Ohne die folgenden Stellen bleibt der Betrag aus der Summe und aus dem Gewinn:

1. `EuerFigures` (`euer-felder.ts`) bekommt `arbeitszimmer`.
2. `EUER_AUSGABEN` (`euer-felder.ts:92-127`) bekommt `arbeitszimmer`, **vor** `tagespauschale`. Ohne den Eintrag summiert `euerTotals` (`euer-erklaerung.ts:38-42`) den Betrag nicht, `E6005301` und `E6007002` bleiben zu niedrig. Die Position ist tragend: `zeilenwerte.test.ts:32` prüft `indexOf("arbeitszimmer") === indexOf("tagespauschale") - 1`.
3. `EUER_FIELDS` (`euer-felder.ts:134-228`) bekommt die Zeile mit dem Kz `E6003101` und dem Label „Aufwendungen für ein häusliches Arbeitszimmer (abziehbar)". `zeilenwerte.test.ts:31` erwartet diesen Text.
4. `EUER_CATEGORY_FIELDS` (`annual.ts:233-274`), steht schon in Baustein 1.
5. `zeilenwerte.ts:110-113` führt heute eine manuelle Zeile `arbeitszimmer`, eingefügt in `:122` (flatMap vor `tagespauschale`). Sie existiert nur, weil Haben `E6003101` bisher nicht übermittelt. Konstante **und** Einfügung fallen weg, sonst steht das Feld doppelt. Ein neuer Test prüft, dass jedes Feld genau einmal vorkommt; die bestehende Reihenfolgeprüfung bleibt.

In `euer-erklaerung.ts`:

- Zweig `year >= 2024`: `E6003101` bekommt `f.arbeitszimmer`, `E6006405` bleibt aus `f.tagespauschale`.
- Zweig `year < 2024` (`:165-170`): heute `sumNode("Arbeitszimmer", "E6003101", f.tagespauschale)`. Neu `f.arbeitszimmer`, wenn gesetzt, sonst weiter `f.tagespauschale`. Keine Addition, weil Nr. 6b Satz 3 („Anstelle der Aufwendungen") die Pauschale gegen die tatsächlichen Kosten stellt und nicht neben sie; der Ausschluss der Tagespauschale steht in Nr. 6c Satz 3.

### 6. Jahrespauschale rechnen

Neue Funktion in `pauschalen.ts`, analog zur Tagespauschale:

```
jahrespauschaleArbeitszimmer(year: number, monate: number): Cents  // 0 vor 2023, hoechstens zwoelf Monate
```

1.260 € für zwölf Monate, 105 € Abzug je vollem Monat ohne die Voraussetzungen, nie negativ, negative Eingabe ergibt 0, mehr als zwölf Monate ebenfalls 0 Abzug.

Die Monatszahl wird erfasst, nicht abgeleitet: Feld „Monate als Mittelpunkt" neben dem Betrag, vorbelegt mit den Monaten der betrieblichen Tätigkeit seit `company.foundedOn`. Ein Aufgabe- oder Enddatum hat die Tabelle nicht (geprüft: keine Spalte, kein Verbraucher), die Vorbelegung rechnet also vom Gründungsdatum bis zum Jahresende. Der Nutzer bestätigt. „Mittelpunkt der gesamten betrieblichen Tätigkeit" ist eine Tatsache, die nur der Nutzer kennt; eine automatische Ableitung wäre eine Behauptung in einer Steuererklärung.

Wichtig für das Fixture: `E6003101` ist eine Netto-Zeile. Haben bucht Aufwand netto und Vorsteuer getrennt (`annual.test.ts:614`). Die Beträge aus dem Beleg sind brutto, die Steuer rechnet `money.ts:23-24` aus dem Bruttobetrag (`taxIncluded`). Der Pauschalenbetrag selbst ist netto, weil er keine Umsatzsteuer trägt.

### 7. Ausschluss: Summe, nicht nur Hinweis

§ 4 Abs. 5 Satz 1 Nr. 6c Satz 3: „Der Abzug der Tagespauschale ist nicht zulässig, soweit … ein Abzug nach Nummer 6b vorgenommen wird." Das gilt für jedes Jahr, nicht nur für 2023, und es gilt monatsgenau: Abgezogen wird nur für die Monate, für die Nr. 6b tatsächlich greift. Ab 2024 stehen die beiden Beträge in zwei Feldern (`E6003101`, `E6006405`), aber wenn beide gebucht sind, ist `E6005301` genauso um den ausgeschlossenen Betrag zu hoch wie 2023.

Deshalb zwei Dinge:

**Normalisierung vor der Summe, ohne die Figuren zu verändern.** Eine benannte Funktion neben `euerUstUmgliedern`, die aus den Figuren die Fassung für die Summenbildung ableitet:

```
ohneAusgeschlosseneTagespauschale(f: EuerFigures, ausschluss?: Cents): EuerFigures
```

Die Funktion gibt die Figuren mit um den übergebenen Betrag gekürzten `tagespauschale` zurück; alle anderen Werte bleiben. Ist nichts zu kürzen, kommt `f` selbst unverändert zurück, keine Kopie. Ohne zweiten Parameter gilt die alte Fassung: ein gesetztes Arbeitszimmer nimmt die Tagespauschale ganzjährig heraus. Der Aufrufer, der die Monate kennt, gibt den Betrag mit, der wirklich zusammenfällt. `f` selbst wird nicht angefasst, und das ist der Punkt: `annual.ts:457` gibt `figures` zurück, `:458` bildet `...euerTotals(figures, ausschluss.betrag)`, `functions/annual.ts:62-63` reicht die Figuren als `euerRows` an die Seite, und `euerRows` filtert Zeilen mit `(figures[key] ?? 0) !== 0` (`euerRows:36`). Eine Mutation nähme die Tagespauschale aus der Anzeige, und der Hinweis könnte den zweiten Betrag nicht mehr nennen.

Die zwei Stellen:

- `annual.ts:435-458` bildet `roheFiguren`, `:457` gibt `figures` zurück, und in `:458` steht `...euerTotals(figures, ausschluss.betrag)`; `figures` bleibt die gebuchte Wahrheit. Der Hinweis liest die Originalzahlen, also `figures.arbeitszimmer` und `figures.tagespauschale`.
- `euer-erklaerung.ts:289-295` rechnet mit derselben Funktion. Dort entsteht keine Zeilenliste aus den Figuren, aber die Knoten müssen mit der Summe übereinstimmen: **alle** Knoten kommen aus der normalisierten Fassung, nicht aus den Originalfiguren. Sonst steht die Tagespauschale als Abzug in `Tagespauschale_1` (`:199`) und fehlt gleichzeitig in `E6005301` (`:233`) und `E6007002` (`:258`) — eine Erklärung, die sich selbst widerspricht. `:295` ist die Zeile, an der `euerTotals` den Gewinn rechnet, kein Knoten.

Das ist keine Anzeigefrage: § 4 Abs. 5 Satz 1 Nr. 6c Satz 3 sagt, der Abzug der Tagespauschale ist nicht zulässig, soweit ein Abzug nach Nr. 6b vorgenommen wird. Was nicht abgezogen wird, darf auch nicht als Abzug in der Zeile stehen. Also: Ist `f.arbeitszimmer` gesetzt und wird kein Ausschlussbetrag übergeben, weist `E6006405` nichts aus (kein Knoten oder 0), und `E6003101` trägt den Arbeitszimmer-Betrag. Gibt der Aufrufer den Betrag mit, steht der verbliebene Rest in `E6006405`. `figures` dient der Anzeige, dem Hinweis und dem Protokoll; die Übermittlung liest `summen`. Genau gesagt: `annualXml` legt `{ ...euer.figures, gewinn: euer.gewinn, anlagen }` als `daten` der Abgabe ab (`annual.ts:794-795`), also rohe Tagespauschale neben schon normalisiertem Gewinn. Heute liest nur `iabBerichtigungNoetig` (`:590-592`, gelesen über `gesendeteEuerWerte` `:594-597`) daraus, es gibt also keinen sichtbaren Widerspruch — der Satz muss es trotzdem sagen, sonst ist der Widerspruch zurück, sobald jemand daraus das Protokoll baut.

`euerTotals(f, ausschluss?)` nimmt den Betrag als optionalen zweiten Parameter und reicht ihn an `ohneAusgeschlosseneTagespauschale` weiter. Optional, nicht Pflicht: Ein Pflichtparameter zöge alle Testaufrufer nach, ein stiller Default macht die Regel unsichtbar. Ohne den Parameter bleibt `euerTotals` die Summe der übergebenen Figuren.

**Hinweis in der Jahresauswertung.** Er nennt beide Beträge, die Summe und die Monate, in denen beides gebucht ist, mit Verweis auf Nr. 6b Satz 3 und Nr. 6c Satz 3. Geprüft wird das Jahr, nicht der Monat; die Monate sind die Anzeige. `euerIssues` (`annual.ts:456-494`) hat heute keine Monatsdaten, und `EuerYear` (`:381-403`) hat kein Feld dafür. Deshalb: die Query über `journal_entries` des Jahres, die die Buchungen mit Herkunft `pauschale` und `pauschaleArbeitszimmer` samt Monat liefert (also `date` aus dem Journal des Jahres, gruppiert nach `substr(date, 1, 7)`), in ein neues Feld `pauschaleMonate: { art: "tagespauschale" | "arbeitszimmer"; monat: string; betrag: Cents }[]` an `EuerYear`, und daraus der Hinweis. Ohne dieses Feld gibt es keine Monatsangabe.

Keine Sperre: Eine Buchung kann im Januar richtig sein und die Abrechnung kommt erst im Dezember. firsttris hat das am 7. Dezember bestätigt.

### 8. Anteil am Beleg — nicht in Stufe 1 gebaut

**Entschieden am 10. Dezember 2026: dieser Baustein gehört nicht in diesen PR.** Er steht in keinem der sieben Schritte der Reihenfolge, und er hängt an derselben Stelle, an der #2796 (Privatanteil nach Fläche bei Miete) inzwischen auf `main` liegt. Gebaut ist die Kategorie als manueller Weg: Wer den Arbeitszimmer-Anteil eines gemischten Belegs buchen will, legt dafür eine eigene Position an. Der automatische Weg über den Privatanteil fehlt und geht als eigener Schnitt weiter, zusammen mit #2853.

Der Abschnitt bleibt als Analyse stehen, damit der nächste Schnitt nicht neu anfängt:

Der Arbeitszimmer-Anteil entsteht aus einem Beleg über den Gesamtbetrag. Der Weg ohne #1926: `privatanteilAbspalten` (`document-split.ts:240`) nimmt einen Prozentsatz. Entscheidend ist die Kategorie der abgespaltenen Position. Heute lässt der Privatanteil den betrieblichen Rest in der Ausgangskategorie `miete`. Für `E6003101` braucht es eine eigene Position `arbeitszimmer`, die den abziehbaren Anteil trägt; das Modell kann das (`document_splits`, `einzigeKontierung`, `documentSplitPosting`).

Einschränkung: `privatanteilAbspalten` nimmt nur ganze Prozente (`document-split.ts:245-246`), während `privatSatz` zwei Nachkommastellen erlaubt. Stufe 1 nimmt ganze Prozent; der Dezimalweg ist ein eigener Schritt.

## Datenmodell

**Keine Migration.** Die Kategorie ist ein String im Kontenplan (`kontenplan.ts:228-288`). Die neue `PauschaleArt` und die neue Herkunft sind TS-Enums auf `text`-Spalten (`schema.ts:1066`, `:2455`), beide ohne CHECK in der Datenbank (`0041_pauschalen.sql`, `0414_snapshot.json`). Geprüft, nicht angenommen.

`own-accounts` braucht nichts: mit `eigenesKonto` in `nicht` ist die Kategorie nicht in `ownAccountParents` (`own-accounts.ts:31-33`).

## Tests

Der Fall aus dem Issue-Thread, mit Beispielbeträgen, als Fixture für die EÜR-Übernahme. Die Steuer ist je Position aus dem Bruttobetrag gerechnet, der Aufwand steht netto:

| Kostenart | Brutto | USt | Vorsteuer | Netto |
|---|---|---|---|---|
| Kaltmiete | 1.700,00 € | 0 % | 0,00 € | 1.700,00 € |
| Betriebskosten | 275,00 € | 0 % | 0,00 € | 275,00 € |
| Heizung/Warmwasser | 245,00 € | 0 % | 0,00 € | 245,00 € |
| Strom Anbieter A | 60,00 € | 19 % | 9,58 € | 50,42 € |
| Strom Anbieter B | 215,00 € | 0 % | 0,00 € | 215,00 € |
| Wasser | 55,00 € | 7 % | 3,60 € | 51,40 € |
| Abwasser | 20,00 € | 0 % | 0,00 € | 20,00 € |
| Gutschrift Nebenkosten | −130,00 € | 0 % | 0,00 € | −130,00 € |
| Summe | 2.440,00 € | | 13,18 € | 2.426,82 € |

Acht Buchungen, drei Sätze, eine Gutschrift. Erwartung: 2.426,82 € auf `E6003101`, 13,18 € Vorsteuer. Der Fall zeigt, dass die Zeile satzunabhängig summiert.

Dazu je Baustein ein Test mit Rotbeweis:

1. Kategorie: Buchen auf 4288/6348, Kontenrahmen-Wechsel, `EUER_CATEGORY_FIELDS` übersetzt.
2. Umbiegung: `pauschale` 2024 von 4287 auf 4288, 4288 mit `pauschale` als 4287, 4288 mit `manuell` und mit `pauschaleArbeitszimmer` bleibt 4288.
3. Fünfte Art: `postEntry` setzt je Art die richtige Herkunft, `postReversal` übernimmt sie aus der aufgehobenen Buchung, `journal-euer.test.ts:264` mit eigener Art ausgenommen und eigenem Fall, `journal-euer.test.ts:281` umgedreht.
4. Pauschale: zwölf Monate 1.260 €, elf 1.155 €, null 0 €, negativ 0 €, dreizehn Monate 0 Abzug; zweite Buchung im selben Jahr wird abgewiesen.
5. EÜR: `E6003101` gefüllt für 2024, `E6005301` und `E6007002` tragen den Betrag, jedes Feld genau einmal in der Zeilenliste, Reihenfolge `arbeitszimmer` vor `tagespauschale`, Label aus `zeilenwerte.test.ts:31`. Ohne Arbeitszimmer bleibt `E6006405` unverändert; mit Arbeitszimmer weist `E6006405` nichts aus, und `E6005301` enthält die Tagespauschale nicht. Beides muss der Test zeigen, sonst ist die Erklärung wieder in sich widersprüchlich.
6. 2023: `E6003101` aus `summen.arbeitszimmer`; ohne Arbeitszimmer bleibt der Altfall; mit beiden greift die Normalisierung, `E6005301` enthält die Tagespauschale dann nicht und der Knoten `Arbeitszimmer` (`:165-170`) trägt den Arbeitszimmer-Betrag.
7. Ausschluss: Hinweis bei Januar und Dezember im selben Jahr, Monate stimmen, nichts genullt. `figures.tagespauschale` und `figures.arbeitszimmer` bleiben nach dem Aufruf unverändert, `euerRows` zeigt beide Zeilen, `euerTotals` rechnet ohne die Tagespauschale. Die Normalisierung wirkt auch für 2024 und später.
8. Pauschalen-Liste: `totals` hat fünf Schlüssel, die Summe auf der Seite enthält die Jahrespauschale, die Kachel erscheint; ein Test je Fall, der ohne die Änderung rot ist (Literalsumme über vier Felder).
9. Oberfläche: `detailText` für eine Arbeitszimmer-Buchung nennt Monate und Betrag und enthält nicht „undefined" — ohne den Zweig rendert sie `REISETAG_LABEL[undefined]`. `pauschaleDatum` gibt für die Jahresart das Jahr aus, nicht den Tag, und `stornoFakten` beschriftet es mit „Jahr". `monatlich()` bleibt unverändert, weil es für die neue Art schon `false` liefert. Das fünfte Formular lässt sich wählen und trägt Jahr und Monate ein; ein Render-Test, der ohne den Zweig nichts findet und damit rot ist.

## Risiken

1. **Doppelzählung mit der Tagespauschale.** Die Zeilen sind getrennt, die Summe wird normalisiert, der Hinweis nennt beide Beträge. Die Verantwortung bleibt beim Nutzer; das gehört in die Doku.
2. **Die Normalisierung ist eine steuerliche Aussage.** Haben nimmt den ausgeschlossenen Betrag aus der Summe, statt ihn stehen zu lassen. Das ist die richtige Zahl, aber der Nutzer muss es im Hinweis sehen, sonst wundert er sich über die Differenz zur gebuchten Tagespauschale.
3. **Herkunft ist ein neuer Wert im `source_type`.** Bestandsbuchungen haben ihn nicht. Kein Backfill; Auswertungen über alte Jahre ändern sich nicht.
4. **Die fünfte Art berührt vier Pauschalen-Tests.** `journal-euer.test.ts:264` und `:281` ändern sich bewusst, `pauschalen.test.ts` bekommt Fälle für die neue Art. Der PR nennt sie einzeln.
5. **Der Anteil bleibt prozentual und ganzzahlig.** Ein fester Betrag je Monat ist mit #1926 verbunden, ein Dezimal-Prozentsatz mit `privatanteilAbspalten`.

## Entschieden am 9. Dezember

1. **Monatszahl:** Eingabe, vorbelegt mit den Monaten der betrieblichen Tätigkeit, vom Nutzer bestätigt.
2. **Kategorie:** `nicht: ["direkt", "eigenesKonto"]`, Begründung in Baustein 1.
3. **Pauschale:** Hinweis, keine Sperre, mit beiden Beträgen und der Summe.
4. **ADR:** ja, `docs/adr/arbeitszimmer-eine-kategorie.md`.
5. **Herkunft:** `pauschaleArbeitszimmer` für die neue Art, `pauschale` bleibt für die vier bestehenden.
6. **Buchungsweg:** fünfte `PauschaleArt`, nicht ein eigener Weg neben `postEntry`. Sie kostet keine Migration und bringt Storno, Liste, Audit und Abgleich mit.
7. **2023:** mitnehmen. `ERSTES_ERKLAERUNGSJAHR` ist 2023, Haben kann das Jahr.
8. **Ausschluss:** Der ausgeschlossene Betrag fällt aus der Summe, für jedes Jahr, über eine benannte Normalisierung vor `euerTotals`; die Figuren selbst bleiben unverändert, damit die Anzeige und der Hinweis beide Beträge zeigen. Der Hinweis bleibt und nennt die Monate.

## Reihenfolge

Der Grund für die neue Schrittfolge: `EuerFigureKey` ist `(typeof EUER_EINNAHMEN)[number] | (typeof EUER_AUSGABEN)[number]` (`euer-felder.ts:131`). Solange `arbeitszimmer` nicht in `EUER_AUSGABEN` steht, kennt der Typ den Wert nicht, und jede `Record<…, EuerFigureKey>`-Zuordnung mit `arbeitszimmer` bricht mit `not assignable`. Das betrifft `EUER_CATEGORY_FIELDS` (`annual.ts:233`) und `PAUSCHALE_FIELDS` (`annual.ts:280`) sowie `EuerFigures`. Die Figur kommt deshalb vor allem anderen, nicht als Schritt 3.

0. **EÜR-Figur zuerst — gebaut in `4217b2642`.** `EuerFigures` (`euer-felder.ts`) bekommt `arbeitszimmer`, `EUER_AUSGABEN` bekommt den Eintrag **vor** `tagespauschale` (`zeilenwerte.test.ts:32` prüft die Nachbarschaft), `EUER_FIELDS` bekommt die Zeile mit `E6003101` und dem Label „Aufwendungen für ein häusliches Arbeitszimmer (abziehbar)" (`zeilenwerte.test.ts:31`). `zeilenwerte.ts:110-113` und die Einfügung in `:122` fallen im selben Schritt weg, sonst steht das Feld doppelt; der neue Test „jedes Feld genau einmal" kommt mit. Damit übersetzt danach jeder weitere Schritt.
1. **Kategorie und Herkunft — gebaut in `610be852c`, Wächter `2df309ba2`, E-Bilanz-Begründung `d4d8f8133`.** `kontenplan.ts` mit `arbeitszimmer` auf 4288/6348, `ebilanz.ts:40`, `KategorieGruppen.ts:9-23`, `EUER_CATEGORY_FIELDS` (`annual.ts:233`) und `PAUSCHALE_FIELDS` (`:280`) mit `arbeitszimmer: "arbeitszimmer"`, dazu `EuerHerkunft`, `sourceType`, `herkunftVon`, `JOURNAL_SOURCE`, `SOURCE_LABELS` und die zwei Linkzweige. Dazu die zwei Tests, die dadurch rot werden (`journal-euer.test.ts:281` und `:264`), im selben Schritt umdrehen, und `KategorieGruppen.test.ts` grün halten.
2. **Fünfte `PauschaleArt` — gebaut in `60cc82d87` und `6d4f8fb44` (fünftes Formular).** in Typ, Labeln, Konten, Schema, `prepare`, `postEntry`, `postReversal`, `listPauschalen` mit `Record<PauschaleArt, Cents>` und die Oberfläche: Summe aus `Object.values`, Kacheln über eine Liste, das fünfte Formular in `pauschalen.tsx:119-122`, der Jahres-Zweig in `pauschaleDatum`, das Label in `stornoFakten` und der Zweig in `detailText`, mit den Tests aus 3.
3. **Rechnung** `jahrespauschaleArbeitszimmer` — gebaut mit `60cc82d87`, nachgeprüft in `4485935e9`. mit Monatsfeld.
4. **Übernahme** in `euer-erklaerung.ts` — gebaut in `b98d17700`. für 2024 und den Vor-2024-Zweig, Knoten-Test.
5. **Normalisierung und Hinweis** — gebaut in `5a7a3ae5d`, nachgezogen in `3f7811c0a`, `2d9dc136b`, `0e3d69fee`, `567e0a376`., an beiden Aufrufstellen, `figures` unverändert, mit `pauschaleMonate` aus dem Journal.
6. **ADR, Doku und Import** — gebaut in `82ed55127`, Plan und Doku nachgezogen in `d07b05cf8`, `20ffc0383`.: `docs/adr/arbeitszimmer-eine-kategorie.md`; die fünf Doku-Stellen (`pauschalen.md:34`, `auswertungen.md:144`, `jahreserklaerung.md:126`, `accountable.md:60`, `buchhaltung.md:180`); dazu die Tabellen und Übersichten, die sonst still veralten: die Kategorietabellen (`belege.md:238-276`, `buchhaltung.md:247-285`), die EÜR-Zuordnungstabelle (`jahreserklaerung.md:71-100`, dort fehlt die Zeile für `E6003101`), die Pauschalen-Übersicht (`pauschalen.md:2, 5, 12-15`) und `packages/import/src/accountable/map.ts:65`, das 4288 auf `miete` abbildet und sonst in `E6003201` landet statt in `E6003101`.

PR mit `Refs #2391`, nicht `Closes`, weil Stufe 2 offen bleibt.

## Bekannte Lücke in der Doku

`docs/belege.md:395` sagt weiter, die EÜR-Zeile fürs Arbeitszimmer kenne Haben noch nicht, während `docs/jahreserklaerung.md:93` sie mit `E6003101` führt und dieser PR sie füllt. Der Widerspruch stammt aus der Doku dieses PRs, nicht aus #2853, und wird mit der ersten Review-Auflage behoben — nicht stillschweigend, sondern hier notiert, damit er nicht als „schon geprüft“ durchgeht.
