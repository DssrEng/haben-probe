---
description: Stufe 1 aus #2391: das Arbeitszimmer als Ausgabekategorie, die Jahrespauschale und die Übernahme nach E6003101.
---
# #2391 Stufe 1: Arbeitszimmer in der Anlage EÜR

## Ausgangslage, im Code geprüft

Drei Befunde, alle gegen `origin/main` (`4f5a28e98`, ein Commit nach `v0.18.0` = `1afb85292`):

1. **Es gibt keine Kategorie für das häusliche Arbeitszimmer.** `kontenplan.ts:235` führt Raumkosten nur unter `miete` („Miete für Geschäftsräume", SKR03 4210, SKR04 6310). Wer den Arbeitszimmer-Anteil bucht, landet dort oder unter „Sonstiger Aufwand"; in beiden Fällen stimmt die Zuordnung in der Auswertung nicht.
2. **Das Konto gibt es, es ist aber historisch von der Tagespauschale belegt.** `kontenaenderungen.ts:44-52` führt für den Zweck „Homeoffice-Tagespauschale" `SKR03 { heute: "4287", frueher: { konto: "4288", name: "Aufwendungen für ein häusliches Arbeitszimmer (abziehbarer Anteil)" } }` und `SKR04 { heute: "6347", frueher: { konto: "6348" } }`, jeweils mit `bisJahr: 2024` und `nurHerkunft: "pauschale"`. 4288 ist also das Konto des häuslichen Arbeitszimmers, auf das bis 2024 die Tagespauschale gebucht wurde; seit 2025 steht die Tagespauschale auf 4287 (`pauschalen.ts:104-107`). Andere Buchungen auf 4288 bleiben Arbeitszimmer, das sagt `pauschalen.ts:123-129` ausdrücklich.
3. **Die EÜR-Zeile ist ab 2024 tot.** `euer-erklaerung.ts:165-170` schreibt für `year >= 2024` die Tagespauschale nach `Tagespauschale_1` / `E6006405`; `E6003101` (Arbeitszimmer, abziehbar) bekommt für 2024 und später keinen Wert, und für Jahre davor den der Tagespauschale. Deshalb muss der Arbeitszimmer-Betrag heute von Hand in Mein ELSTER nachgetragen werden.

Was es nicht gibt: keine Erfassung tatsächlicher Arbeitszimmerkosten in der Anlage N, entgegen dem Issue-Text. `packages/core/src/arbeitnehmer.ts` existiert nicht. Die Tagespauschale steckt in `packages/core/src/pauschalen.ts:38` (`homeofficeSatz`, pro Tag und Höchstzahl Tage).

## Zuschnitt

Stufe 1, wie am 7. Dezember zugesagt und von firsttris bestätigt:

- Eine Kategorie „Häusliches Arbeitszimmer (abziehbarer Anteil)" auf SKR03 4288 und SKR04 6348.
- Die Jahrespauschale 1.260 € nach § 4 Abs. 5 Satz 1 Nr. 6b EStG, um 105 € je vollem Kalendermonat gekürzt, in dem die Voraussetzungen des Satzes 2 (Mittelpunkt der gesamten betrieblichen Tätigkeit) nicht vorliegen, nie negativ.
- Ein eigener Buchungsweg für diese Pauschale mit einer eigenen Herkunft, damit sie nicht als Tagespauschale gelesen wird.
- Übernahme der gebuchten Kosten und der Pauschale nach `E6003101`, für 2023 und später.
- Hinweis in der Jahresauswertung, wenn im selben Jahr Tagespauschale und Arbeitszimmer gebucht sind.

Nicht in Stufe 1: Rechner für Flächen- und Nutzungsanteil, Aufstellung als PDF, Gebäude-AfA bei Eigentum, gemeinsame Erfassung mit der Anlage N. Das bleibt Stufe 2, wie firsttris am 2. Dezember zugesagt hat.

## Bausteine

### 1. Kategorie

`kontenplan.ts:228-288`, neuer Eintrag neben `miete`:

```
arbeitszimmer: { label: "Häusliches Arbeitszimmer (abziehbarer Anteil)", SKR03: "4288", SKR04: "6348", nicht: ["direkt", "eigenesKonto"] }
```

`direkt` ausgeschlossen, weil der Anteil aus einem Beleg über den Gesamtbetrag entsteht. Die Jahrespauschale ist die Ausnahme: Sie kommt über den eigenen Buchungsweg aus Baustein 2 und nicht über die Regel für Belege. `eigenesKonto` ausgeschlossen, weil 4288 und 6348 die einzigen DATEV-Konten für diesen Zweck sind und ein eigenes Konto die gebuchten Beträge aus der Auswertung der Kategorie herausnehmen würde; ein Konto, das die Kategorie nicht kennt, findet `euerZuordnung` nicht. Begründung in `docs/adr/arbeitszimmer-eine-kategorie.md`.

Der Kontenrahmen-Wechsel ist gedeckt: `kontenrahmen-wechsel.test.ts:44-50` läuft über alle `EXPENSE_CATEGORY_KEYS` in beide Richtungen, die neue Kategorie wird also automatisch mitgeprüft. 4288/6348 steht zusätzlich in der Pauschalen-Probe (`:57`). Ein eigener Regressionstest für den Wechsel schadet nicht, ist aber keine Lücke.

Derselbe Schritt braucht den Eintrag in `EUER_CATEGORY_FIELDS` (`annual.ts:233-274`). Der Typ ist `Record<Aufwandskategorie, EuerFigureKey>`; ohne `arbeitszimmer: "arbeitszimmer"` übersetzt der Zwischenstand nicht. Das gehört hierher und nicht in Baustein 5, sonst ist jeder Commit dazwischen rot.

### 2. Eigener Buchungsweg mit eigener Herkunft

Der Punkt, an dem ein Entwurf falsch gebaut hätte: Eine Buchung auf 4288 mit der Herkunft `pauschale` wird in der Auswertung zu 4287 umgebogen (`heutigesKonto`, `kontenaenderungen.ts:124-126`), und 4287 ist `homeoffice` (`pauschalen.ts:104-107`). Über `pauschaleArtDesKontos` landet sie damit in `pauschale:homeoffice` und über `PAUSCHALE_FIELDS` in `E6006405` statt in `E6003101`.

Entschieden am 9. Dezember: Die Jahrespauschale bekommt einen eigenen Buchungsweg, keine fünfte `PauschaleArt`. Die vier bestehenden Pauschalen haben feste Konto-Paare in `PAUSCHALE_KONTEN` (`pauschalen.ts:104`), und die Jahrespauschale gehört auf das Konto der Kategorie, nicht auf ein Pauschalenkonto. Eine fünfte Art zöge `PAUSCHALE_LABEL`, `PAUSCHALE_KONTEN`, `PAUSCHALE_FIELDS`, `pauschaleInputSchema` (`pauschalen.ts:41`), `prepare`, `postEntry`, `listPauschalen` und die Oberfläche mit, ohne dass eines davon anders wäre als bei den vier.

Änderungen:

- `EuerHerkunft` (`journal-euer.ts:68`) bekommt `"pauschaleArbeitszimmer"`.
- `sourceType` in `schema.ts:2455` bekommt denselben Wert. Das ist ein TS-Enum auf einer `text`-Spalte, keine Datenbank-Constraint, also keine Migration.
- `herkunftVon` (`auswertungen/euer-journal-wirkung.ts:39-45`) bildet `sourceType` auf `EuerHerkunft` ab und muss den neuen Wert liefern. Ohne die Zeile käme die Buchung als `sonst` an und die Verzweigung in `euerZuordnung` wäre toter Code.
- `euerZuordnung` (`journal-euer.ts:79-95`) gibt für das Konto der Kategorie mit dieser Herkunft `arbeitszimmer` zurück, geprüft vor der Pauschalen-Erkennung.
- `pauschalen.ts`: `postEntry` (`:196-209`) setzt heute fest `sourceType: "pauschale"`. Der neue Weg bekommt eine eigene Funktion neben `postEntry`, mit `sourceType: "pauschaleArbeitszimmer"`, dem Konto der Kategorie (`EXPENSE_CATEGORIES.arbeitszimmer[kontenrahmen]`) und dem Gegenkonto Privateinlage. `pauschaleInputSchema` bleibt unverändert; die Jahrespauschale ist eine eigene Eingabe mit Monatszahl.
- `gilt()` in `kontenaenderungen.ts` prüft `nurHerkunft: "pauschale"`. Die neue Herkunft wird deshalb nicht umgebogen, 4288 bleibt 4288.

Damit sind Arbeitszimmer-Pauschale und Tagespauschale auf zwei Konten und zwei Zeilen getrennt, obwohl beide dasselbe Thema haben.

### 3. Umbiegung 4288: Richtung festhalten

Die Umbiegung bleibt, wie sie ist: `bisJahr: 2024`, `nurHerkunft: "pauschale"`. Beide Richtungen gehören in einen Test, und die erste ist die, die ein Entwurf falsch hatte:

- `kontoImBuchungsjahr(kr, 4287, 2024, "pauschale")` = 4288. Eine neue Tagespauschale für 2024 und früher gehört auf 4288, nicht auf 4287. Das ist grün in `kontenaenderungen.test.ts:31-35`.
- `heutigesKonto(kr, 4288, "pauschale")` = 4287. Eine 4288-Pauschale wird in der Auswertung als 4287 gelesen.
- `heutigesKonto(kr, 4288, "beleg")` = 4288 und `heutigesKonto(kr, 4287, "beleg")` = 4287. Belegbuchungen bleiben, wo sie sind (`kontenaenderungen.test.ts:135-136`).

### 4. EÜR-Zuordnung von 4288 und 6348

`journal-euer.ts:84-88` sagt heute: „das Arbeitszimmer nur für eine Pauschale (#2015), andere Buchungen dort zählen nach dem Konto". Mit der neuen Kategorie braucht es beide Wege:

- Herkunft `pauschaleArbeitszimmer` auf 4288/6348 ergibt `arbeitszimmer` (Baustein 2).
- Herkunft `beleg` oder `sonst` auf 4288/6348 ergibt ebenfalls `arbeitszimmer`, über die Kategorie-Zuordnung und nicht über das Konto.

Rotbeweis: eine Buchung auf 4288 mit Herkunft `beleg` vor der Änderung falsch zugeordnet. Der heutige Zustand ist, dass `euerZuordnung` für 4288 `null` liefert und `journal-euer.ts:212-213` die Zeile mit `continue` überspringt. Die Buchung fehlt also ganz in der EÜR; sie fällt nicht in `uebrige`. Der Test muss diese Erwartung festhalten, sonst schreibt er einen falschen Zustand fest.

### 5. EÜR-Übernahme: die ganze Kette

Die Zeile im XML reicht nicht. Ohne die folgenden Stellen bleibt der Betrag aus der Summe und aus dem Gewinn:

1. `EuerFigures` (`euer-felder.ts`) bekommt `arbeitszimmer`.
2. `EUER_AUSGABEN` (`euer-felder.ts:92-127`) bekommt `arbeitszimmer`, **vor** `tagespauschale`. Ohne den Eintrag summiert `euerTotals` (`euer-erklaerung.ts:38-42`) den Betrag nicht, `E6005301` und der Gewinn `E6007002` bleiben zu niedrig, obwohl der XML-Node geschrieben wird. Die Position ist tragend: `zeilenwerte.test.ts:32` prüft `indexOf("arbeitszimmer") === indexOf("tagespauschale") - 1`. Ans Ende gehängt fällt der Test.
3. `EUER_FIELDS` (`euer-felder.ts:134-228`) bekommt die Zeile, sonst fehlt sie in der Vorschau.
4. `EUER_CATEGORY_FIELDS` (`annual.ts:233-274`) bekommt `arbeitszimmer: "arbeitszimmer"`. Steht schon in Baustein 1, weil der Zwischenstand sonst nicht übersetzt.
5. `zeilenwerte.ts:110-113` führt heute eine manuelle Zeile `arbeitszimmer`. Sie existiert nur, weil Haben `E6003101` bisher nicht übermittelt. Mit `EUER_AUSGABEN` entsteht ein zweiter Eintrag mit demselben Feld, und `zeilenwerte.test.ts:32` prüft nur `indexOf` und merkt es nicht. Die manuelle Zeile fällt weg, und ein neuer Test prüft, dass jedes Feld genau einmal vorkommt. Die bestehende Reihenfolgeprüfung bleibt erhalten.

In `euer-erklaerung.ts`:

- Zweig `year >= 2024`: `E6003101` bekommt `f.arbeitszimmer`. `E6006405` bleibt aus `f.tagespauschale` und unverändert.
- Zweig `year < 2024` (`:165-170`): heute `sumNode("Arbeitszimmer", "E6003101", f.tagespauschale)`. Neu: `f.arbeitszimmer`, wenn es gesetzt ist, sonst weiter `f.tagespauschale`. Keine Addition der beiden, weil Nr. 6b Satz 3 („Anstelle der Aufwendungen") sie ausschließt. So bleibt eine bestehende Erklärung von 2023 unverändert, solange niemand Arbeitszimmerkosten bucht, und wer sie bucht, bekommt sie in `E6003101`.

### 6. Jahrespauschale rechnen, netto prüfen

Neue Rechnung in `pauschalen.ts`, analog zur Tagespauschale:

```
jahrespauschaleArbeitszimmer(monate: number): Cents
```

1.260 € für zwölf Monate, 105 € Abzug je vollem Monat ohne die Voraussetzungen, nie negativ, negative Eingabe ergibt 0. Die Funktion trägt kein Jahr; die Jahresgrenze setzt der Buchungsweg (Baustein 2) und die Auswertung (Baustein 5).

Die Monatszahl wird erfasst, nicht abgeleitet: Feld „Monate als Mittelpunkt" neben dem Betrag, vorbelegt mit den Monaten der betrieblichen Tätigkeit aus Gründungs- und Aufgabedatum. Der Nutzer bestätigt. „Mittelpunkt der gesamten betrieblichen Tätigkeit" ist eine Tatsache, die nur der Nutzer kennt; eine automatische Ableitung wäre eine Behauptung in einer Steuererklärung. Die Vorbelegung nimmt die Arbeit im Gründungsjahr ab.

Wichtig für das Fixture: `E6003101` ist eine Netto-Zeile. Haben bucht Aufwand netto und Vorsteuer getrennt (`annual.test.ts:614`: Waren 25.000, Vorsteuer 4.750). Die Beträge aus dem Beleg sind brutto, die Steuer rechnet `money.ts:23-24` aus dem Bruttobetrag (`taxIncluded`). Der Pauschalenbetrag selbst ist netto, weil er keine Umsatzsteuer trägt.

### 7. Ausschluss Tagespauschale, jahresweit

Kein stilles Nullsetzen. In der Jahresauswertung ein Hinweis, der die betroffenen Monate nennt, mit Verweis auf § 4 Abs. 5 Satz 1 Nr. 6b Satz 3 und Nr. 6c Satz 3 EStG. Der Hinweis nennt beide Beträge und die Summe, damit sichtbar ist, wie viel zu hoch die Zeile steht, nicht nur dass etwas kollidiert.

Geprüft wird das Jahr, nicht der Monat: Nr. 6c Satz 3 sagt „soweit ein Abzug nach Nummer 6b vorgenommen wird", und das ist eine Jahresregel. Die Monate sind nur die Anzeige. Bucht jemand die Tagespauschale im Januar und das Arbeitszimmer im Dezember, liegt die Doppelung genauso vor. `euerIssues` (`annual.ts:456-494`) hat heute keine Monatsdaten; die Query muss die Buchungen des Jahres mit Monat liefern, damit der Hinweis die Monate nennen kann.

Keine Sperre: Eine Buchung kann im Januar richtig sein und die Abrechnung kommt erst im Dezember. firsttris hat das am 7. Dezember so bestätigt.

### 8. Anteil am Beleg

Der Arbeitszimmer-Anteil entsteht aus einem Beleg über den Gesamtbetrag, nicht aus einer eigenen Ausgabe. Ein Entwurf wollte das über #1926 (absoluter Privatanteil) lösen und stand damit auf einer offenen Nummer.

Der Weg ohne #1926: `privatanteilAbspalten` (`document-split.ts:240`) nimmt einen Prozentsatz und reicht dafür aus. Entscheidend ist die Kategorie der abgespaltenen Position. Heute lässt der Privatanteil den betrieblichen Rest in der Ausgangskategorie `miete`. Für `E6003101` braucht es eine eigene Position `arbeitszimmer`, die den abziehbaren Anteil trägt; das Modell kann das (`document_splits`, `einzigeKontierung`, `documentSplitPosting`), es braucht nur die Kategorie auf der Position.

Stufe 1 nutzt also den prozentualen Weg und legt den betrieblichen Anteil in einer eigenen Position `arbeitszimmer` ab. Einschränkung, die im Plan stehen muss: `privatanteilAbspalten` nimmt nur ganze Prozente (`document-split.ts:245-246` lehnt nicht-ganze Zahlen ab), während `privatSatz` zwei Nachkommastellen erlaubt. Für 12,5 % braucht es den Dezimalweg, sonst schreibt der Plan „ganze Prozent". Stufe 1 nimmt ganze Prozent; der Dezimalweg ist ein eigener Schritt, wenn jemand ihn braucht.

Ein absoluter Anteil (#1926) ist erst nötig, wenn jemand mit festem Betrag statt Prozentsatz rechnet; das ist nicht Voraussetzung.

## Datenmodell

Keine Migration. Die Kategorie ist ein String im Kontenplan (`kontenplan.ts:228-288`, „Kein Enum: Die Ausgabekategorien wachsen, gebuchte Werte bleiben gültig"). Die neue Herkunft ist ein TS-Enum auf einer `text`-Spalte (`schema.ts:2455`), keine Datenbank-Constraint. Damit entsteht kein Konflikt mit der Migrationsnummer, anders als bei #2796.

`own-accounts` braucht nichts: mit `eigenesKonto` in `nicht` ist die Kategorie nicht in `ownAccountParents` (`own-accounts.ts:31-33`), ein eigenes Konto ist nicht möglich.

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

Acht Buchungen, drei Sätze, eine Gutschrift. Erwartung: 2.426,82 € auf `E6003101`, unabhängig von den Sätzen; 13,18 € Vorsteuer aus den Buchungen, nicht aus dem Konto. Der Fall zeigt, dass die Zeile satzunabhängig summiert. Er belegt nicht, dass die Steuer an der Position hängt; dafür bräuchte es einen Beleg mit zwei Positionen in einer Buchung, und das ist ein eigener Test.

Dazu je Baustein ein Test mit Rotbeweis:

1. Kategorie: Buchen auf 4288/6348, Kontenrahmen-Wechsel hin und zurück, `EUER_CATEGORY_FIELDS` übersetzt.
2. Umbiegung in beiden Richtungen: `pauschale` 2024 von 4287 auf 4288, 4288 in der Auswertung als 4287, `beleg` bleibt auf beiden Konten.
3. Herkunft: Arbeitszimmer-Pauschale landet in `arbeitszimmer`, Tagespauschale weiter in `pauschale:homeoffice`; `herkunftVon` liefert den neuen Wert und nicht `sonst`.
4. Pauschale: zwölf Monate 1.260 €, elf 1.155 €, null 0 €, negativ 0 €.
5. EÜR: `E6003101` gefüllt für 2024, `E6006405` unverändert, `euer.ausgaben` und `euer.gewinn` enthalten den Betrag, die XML-Knoten `E6005301` und `E6007002` tragen ihn ebenfalls, jedes Feld genau einmal in der Zeilenliste, die Reihenfolge `arbeitszimmer` vor `tagespauschale` bleibt.
6. 2023: eine Buchung mit `arbeitszimmer` landet in `E6003101`; ohne sie bleibt der Altfall (Tagespauschale in `E6003101`) unverändert; beide zusammen ergeben keine Addition, der Hinweis aus 7 meldet die Doppelung.
7. Ausschluss: Hinweis bei Januar und Dezember im selben Jahr, die Monate stimmen, nichts wird genullt.

## Risiken

1. **Doppelzählung mit der Tagespauschale.** Beide Zeilen sind getrennt (`E6003101` gegen `E6006405`), die Addition ist ausgeschlossen (Nr. 6b Satz 3: „Anstelle der Aufwendungen"). Der Hinweis ist keine Sperre, die Verantwortung bleibt beim Nutzer. Das gehört in die Doku.
2. **Pauschale und tatsächliche Kosten im selben Jahr.** Das Wahlrecht schließt die Addition aus, technisch verhindert es niemand. Der Hinweis nennt beide Beträge und die Summe.
3. **Herkunft ist ein neuer Wert im `source_type`.** Bestandsbuchungen haben ihn nicht, der neue Wert kommt nur mit Stufe 1. Kein Backfill nötig; Auswertungen über alte Jahre finden ihn nicht und ändern sich nicht.
4. **2023 bekommt einen neuen Zweig.** Der Altfall bleibt, solange niemand Arbeitszimmerkosten bucht; wer sie bucht, sieht sie in `E6003101` und die Tagespauschale nicht mehr. Der Hinweis aus 7 macht die Doppelung sichtbar.
5. **Der Anteil bleibt prozentual und ganzzahlig.** Ein fester Betrag je Monat ist mit #1926 verbunden, ein Dezimal-Prozentsatz mit `privatanteilAbspalten`; beides ist nicht Teil von Stufe 1.

## Entschieden am 9. Dezember

1. **Monatszahl:** Eingabe, vorbelegt mit den Monaten der betrieblichen Tätigkeit, vom Nutzer bestätigt. „Mittelpunkt der Tätigkeit" ist eine Tatsache, die nur der Nutzer kennt.
2. **Kategorie:** `nicht: ["direkt", "eigenesKonto"]`, Begründung in Baustein 1.
3. **Pauschale:** Hinweis, keine Sperre, mit beiden Beträgen und der Summe.
4. **ADR:** ja, `docs/adr/arbeitszimmer-eine-kategorie.md`. Es ist eine Entscheidung über das Kontenmodell, und die Begründung gehört nicht in einen Issue-Kommentar, der irgendwann zu ist.
5. **Herkunft der Pauschale:** eigene Herkunft `pauschaleArbeitszimmer` statt `pauschale`, weil `pauschale` auf 4288 als Tagespauschale gelesen wird.
6. **Buchungsweg:** eigener Weg neben `postEntry`, keine fünfte `PauschaleArt`. Die vier Pauschalen haben feste Konto-Paare, die Jahrespauschale gehört auf das Konto der Kategorie.
7. **2023:** mitnehmen. `ERSTES_ERKLAERUNGSJAHR` ist 2023, Haben kann das Jahr; ein gesperrtes Jahr schafft mehr Sonderfälle als es spart. Der Vor-2024-Zweig nimmt `f.arbeitszimmer`, wenn es gesetzt ist.

## Reihenfolge

0. Kategorie, `EUER_CATEGORY_FIELDS` und die Herkunft (`EuerHerkunft`, `sourceType`, `herkunftVon`) zusammen. Ohne den Eintrag übersetzt der Zwischenstand nicht, ohne die Herkunft wird die Pauschale falsch verdrahtet.
1. Umbiegung und EÜR-Zuordnung, mit Tests.
2. Buchungsweg der Jahrespauschale und die Rechnung mit Monatsfeld.
3. EÜR-Übernahme mit der ganzen Kette und dem Summen- und Knoten-Test.
4. Der 2023-Zweig.
5. Ausschluss-Hinweis, jahresweit, mit Monatsangabe.
6. ADR, Doku und Import: `docs/adr/arbeitszimmer-eine-kategorie.md`, die fünf Doku-Stellen (`pauschalen.md:34`, `auswertungen.md:144`, `jahreserklaerung.md:126`, `accountable.md:60`, `buchhaltung.md:180`) und `import/src/accountable/map.ts:65`, das 4288 heute auf `miete` abbildet und sonst in `E6003201` landet statt in `E6003101`.

PR mit `Refs #2391`, nicht `Closes`, weil Stufe 2 offen bleibt.
