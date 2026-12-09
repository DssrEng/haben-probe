# #2391 Stufe 1: Arbeitszimmer in der Anlage EÜR

## Ausgangslage, im Code geprüft

Drei Befunde, alle gegen `origin/main` (4f5a28e98, v0.18.0):

1. **Es gibt keine Kategorie für das häusliche Arbeitszimmer.** `kontenplan.ts:235` führt Raumkosten nur unter `miete` („Miete für Geschäftsräume", SKR03 4210, SKR04 6310). Wer den Arbeitszimmer-Anteil bucht, landet dort oder unter „Sonstiger Aufwand"; in beiden Fällen stimmt die Zuordnung in der Auswertung nicht.
2. **Das Konto existiert, ist aber für die Tagespauschale gebogen.** `kontenaenderungen.ts:49` führt `SKR03: { heute: "4287", frueher: { konto: "4288", name: "Aufwendungen für ein häusliches Arbeitszimmer (abziehbarer Anteil)" } }`, mit `bisJahr: 2024` und `nurHerkunft: "pauschale"`. Die Umbiegung trifft also schon heute nur Pauschalenbuchungen. Neue Buchungen mit anderer Herkunft bleiben auf 4288.
3. **Die EÜR-Zeile ist ab 2024 tot.** `euer-erklaerung.ts:165-170` schreibt für `year >= 2024` die Tagespauschale nach `Tagespauschale_1` / `E6006405`; `E6003101` (Arbeitszimmer, abziehbar) bekommt nur für Jahre vor 2024 einen Wert, und dort den der Tagespauschale. Deshalb muss der Arbeitszimmer-Betrag heute von Hand in Mein ELSTER nachgetragen werden.

Was es nicht gibt: keine Erfassung tatsächlicher Arbeitszimmerkosten in der Anlage N, entgegen dem Issue-Text. `packages/core/src/arbeitnehmer.ts` existiert nicht. Die Pauschale steckt in `packages/core/src/pauschalen.ts:38` (`homeofficeSatz`, pro Tag und Höchstzahl Tage).

## Zuschnitt

Stufe 1, wie am 7. Dezember zugesagt und von firsttris bestätigt:

- Eine Kategorie „Häusliches Arbeitszimmer (abziehbarer Anteil)" auf SKR03 4288 und SKR04 6348.
- Die Jahrespauschale 1.260 € nach § 4 Abs. 5 Satz 1 Nr. 6b EStG, um 105 € je vollem Monat ohne die Voraussetzungen gekürzt, auf demselben Konto.
- Übernahme der gebuchten Kosten und der Pauschale nach `E6003101` in der Anlage EÜR, ab 2024.
- Hinweis in der Jahresauswertung, wenn im selben Monat Tagespauschale und Arbeitszimmer gebucht sind.

Nicht in Stufe 1: Rechner für Flächen- und Nutzungsanteil, Aufstellung als PDF, Gebäude-AfA bei Eigentum, gemeinsame Erfassung mit der Anlage N. Das bleibt Stufe 2, wie firsttris am 2. Dezember zugesagt hat.

## Bausteine

### 1. Kategorie

`kontenplan.ts`, neuer Eintrag neben `miete`:

```
arbeitszimmer: { label: "Häusliches Arbeitszimmer (abziehbarer Anteil)", SKR03: "4288", SKR04: "6348", nicht: [] }
```

`nicht: []` bedeutet: alle Buchungswege offen, auch direkt und mit eigenem Konto. Prüfen, ob das gewollt ist; bei `hardware` sind `direkt` und `eigenesKonto` ausgeschlossen.

Der Kontenrahmen-Wechsel SKR03/SKR04 muss die Kategorie mitnehmen. `kontenrahmen-wechsel.test.ts:57` führt den Fall schon als Beispiel (`{ SKR03: "4288", SKR04: "6348" }`), es braucht den Kategorie-Fall dazu.

### 2. Umbiegung 4288

`kontenaenderungen.ts:49` bleibt, wie es ist: `bisJahr: 2024`, `nurHerkunft: "pauschale"`. Zu prüfen und mit Test abzusichern ist beides:

- Eine Buchung mit Herkunft `pauschale` und Jahr ≤ 2024 geht auf 4287.
- Eine Buchung mit Herkunft `beleg` geht auf 4288, auch im Jahr 2024.

### 3. Jahrespauschale

Neue Rechnung, analog zur Tagespauschale in `pauschalen.ts`:

```
jahrespauschaleArbeitszimmer(monateMitVoraussetzungen: number): Cents
```

1.260 € für zwölf Monate, 105 € Abzug je vollem Monat ohne die Voraussetzungen, nie negativ. Woher die Monatszahl kommt, ist offen: aus den Monaten der betrieblichen Tätigkeit (wie in der Anlage N) oder aus einer Eingabe. Das ist die erste Entscheidung, die der Plan offen lässt.

Bucheigenschaft: Auf demselben Konto wie die tatsächlichen Kosten, getrennt über die Herkunft (`pauschale` gegen `beleg`), so wie es die Fahrtkosten machen (`pauschalen.ts:105`).

### 4. EÜR-Übernahme

`packages/elster/src/euer-erklaerung.ts`, im Zweig `year >= 2024`:

- `E6003101` bekommt die Summe aus gebuchten Arbeitszimmer-Kosten plus Jahrespauschale.
- `E6006405` (`Tagespauschale_1`) bleibt unverändert aus `f.tagespauschale`.
- Für Jahre vor 2024 bleibt der bestehende Zweig, damit alte Erklärungen reproduzierbar sind.

`EuerFigures` braucht ein Feld `arbeitszimmer`. Die Zeile `zeilenwerte.ts:106` kennt beide Spalten schon (`E6005102` nicht abziehbar, `E6003101` abziehbar); zu prüfen ist, ob die Anzeige den neuen Wert aufnimmt oder eine zweite Quelle braucht.

### 5. Ausschluss Tagespauschale

Kein stilles Nullsetzen. In der Jahresauswertung ein Hinweis, der die Monate nennt, in denen beides gebucht ist, mit Verweis auf § 4 Abs. 5 Satz 1 Nr. 6b und 6c EStG. firsttris hat das am 7. Dezember so bestätigt.

## Datenmodell

**Keine Migration.** Die Kategorie ist ein String, der Kontenplan ist Code (`schema.ts:3732`: „Kein Enum: Die Ausgabekategorien wachsen, gebuchte Werte bleiben gültig"). Damit entsteht kein Konflikt mit der Migrationsnummer, anders als bei #2796.

Zu prüfen bleibt, ob `own-accounts` (#270) für die neue Kategorie etwas braucht: Ein eigenes Sachkonto je Kategorie muss auf 4288 zeigen können.

## Tests

Der Fall aus dem Issue-Thread, mit Beispielbeträgen, als Fixture für die EÜR-Übernahme:

| Kostenart | Betrag | USt | Vorsteuer |
|---|---|---|---|
| Kaltmiete | 1.700,00 € | 0 % | 0,00 € |
| Betriebskosten | 275,00 € | 0 % | 0,00 € |
| Heizung/Warmwasser | 245,00 € | 0 % | 0,00 € |
| Strom Anbieter A | 60,00 € | 19 % | 9,58 € |
| Strom Anbieter B | 215,00 € | 0 % | 0,00 € |
| Wasser | 55,00 € | 7 % | 3,60 € |
| Abwasser | 20,00 € | 0 % | 0,00 € |
| Gutschrift Nebenkosten | −130,00 € | 0 % | 0,00 € |
| Summe | 2.440,00 € | | 13,18 € |

Acht Buchungen, drei Sätze, eine Gutschrift. Erwartung: 2.440,00 € auf `E6003101`, unabhängig von den Sätzen; 13,18 € Vorsteuer aus den Buchungen, nicht aus dem Konto.

Dazu je Baustein ein Test mit Rotbeweis:

1. Kategorie: Buchen auf 4288/6348, Kontenrahmen-Wechsel hin und zurück.
2. Umbiegung: `pauschale` ≤ 2024 auf 4287, `beleg` im selben Jahr auf 4288.
3. Pauschale: zwölf Monate 1.260 €, elf Monate 1.155 €, null Monate 0 €, negative Eingabe 0 €.
4. EÜR: `E6003101` gefüllt ab 2024, `E6006405` unverändert, Vor-2024-Zweig unverändert.
5. Ausschluss: Hinweis nennt die richtigen Monate, setzt nichts auf null.

## Risiken

1. **Doppelzählung mit der Tagespauschale.** Wenn beide in `E6003101` landen, ist die Erklärung zu hoch. Der Ausschluss ist ein Hinweis, keine Sperre; die Verantwortung bleibt beim Nutzer. Das ist so gewollt, aber es muss in der Doku stehen.
2. **Pauschale gegen tatsächliche Kosten.** Beides auf demselben Konto heißt: Wer beides bucht, addiert sie. Das ist steuerlich falsch (Wahlrecht, nicht Addition). Zu klären ist, ob ein Hinweis reicht oder ob die Pauschale gesperrt wird, sobald tatsächliche Kosten im Jahr gebucht sind.
3. **Monatszahl der Pauschale.** Ohne klare Quelle ist die Kürzung nicht nachvollziehbar. Das ist die größte offene Stelle im Zuschnitt.
4. **Kein Beleg für den Anteil.** Der Arbeitszimmer-Anteil ist keine Buchung mit eigenem Beleg; der Beleg belegt den Gesamtbetrag. firsttris hat am 3. Dezember entschieden, dass das über den Privatanteil am Beleg läuft (#1926 für den absoluten Anteil). Stufe 1 setzt darauf auf.

## Offene Entscheidungen

1. Woher kommt die Monatszahl für die Jahrespauschale: aus den Monaten der betrieblichen Tätigkeit wie in der Anlage N, oder aus einer Eingabe in den Einstellungen?
2. `nicht: []` bei der Kategorie, oder `direkt` und `eigenesKonto` ausschließen wie bei `hardware`?
3. Reicht beim Zusammentreffen von Pauschale und tatsächlichen Kosten ein Hinweis, oder soll die Pauschale gesperrt werden?
4. Braucht es eine ADR für die Entscheidung „eine Kategorie, keine Unterkonten je Steuersatz"? Die Begründung steht im Issue-Kommentar vom 9. Dezember, sie gehört aber ins Repo, wenn sie das Kontenmodell betrifft.

## Reihenfolge

1. Kategorie und Umbiegung, mit Tests (kleinster Schritt, sofort prüfbar)
2. Pauschale, mit Tests
3. EÜR-Übernahme, mit dem Fixture oben
4. Ausschluss-Hinweis
5. Doku: `docs/belege.md` oder `docs/buchhaltung.md`, je nachdem wo die Kategorien erklärt sind

PR mit `Refs #2391`, nicht `Closes`, weil Stufe 2 offen bleibt.
