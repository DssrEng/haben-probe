---
title: "Entscheidung: eine Kategorie für das häusliche Arbeitszimmer, keine Unterkonten je Steuersatz"
description: >-
  Entscheidung zu #2391: Das häusliche Arbeitszimmer bekommt eine Ausgabenkategorie auf 4288 (SKR04 6348).
  Die drei Steuersätze bleiben an den Buchungen, nicht am Konto; Unterkonten 4288/0, /7, /19 werden nicht gebaut.
---

# Entscheidung: eine Kategorie für das häusliche Arbeitszimmer, keine Unterkonten je Steuersatz

**Status:** angenommen, Umsetzung in [#2810](https://github.com/Speicherstadt/haben/pull/2810) (Stufe 1).
**Bezug:** [#2391](https://github.com/Speicherstadt/haben/issues/2391), [#2015](https://github.com/Speicherstadt/haben/issues/2015),
[#1926](https://github.com/Speicherstadt/haben/issues/1926), [Kontenrahmen je Jahr und frühere Konten](kontenrahmen-ausgaben.md).

## Ausgangslage

Die Kosten eines häuslichen Arbeitszimmers laufen über mehrere Buchungen mit unterschiedlichen Steuersätzen. Im typischen Fall sind das Kaltmiete und Betriebskosten steuerfrei, Strom mit 19 Prozent und Wasser mit 7 Prozent, dazu eine Gutschrift aus der Nebenkostenabrechnung, die im Folgejahr zufließt. Ein Jahr hat damit schnell acht Buchungen und drei Steuersätze.

Der Vorschlag im Issue-Thread war, das Konto nach Steuersatz zu trennen: 4288/0, 4288/7, 4288/19. Damit wäre die Vorsteuer aus dem Kontensaldo ableitbar.

## Entscheidung

Eine Kategorie „Häusliches Arbeitszimmer (abziehbarer Anteil)" auf SKR03 4288 und SKR04 6348. Keine Unterkonten. Die Steuersätze bleiben dort, wo sie schon sind: an der Belegposition und an der Buchung.

## Begründung

**Die Steuer hängt nicht am Konto.** `schema.ts:2893` beschreibt die Belegposition mit Kategorie, Steuersatz, Netto und dem Anteil an der Steuer des Satzes. `schema.ts:2759` hält `vorsteuer_abzug` je Buchung fest. Die Umsatzsteuer-Voranmeldung wird aus den Buchungen gerechnet, nie aus Kontensalden. Aus dem Konto 4288 ist die Vorsteuer nicht ableitbar, aus den Buchungen darauf ist sie es vollständig.

**Der Kontenrahmen kennt das Konto als eines.** SKR03 führt 4288, SKR04 führt 6348. Unterkonten sind im DATEV-Standard nicht vorgesehen. Der Wechsel zwischen den Rahmen müsste sie mitnehmen, und ein Steuerberater, der 4288 liest, erwartet eine Summe.

**Die EÜR-Zeile summiert unabhängig vom Satz.** `E6003101` (Aufwendungen für ein häusliches Arbeitszimmer, abziehbar) fasst alle Beträge zusammen. Für die Zuordnung dorthin spielt die Aufteilung nach Steuersatz keine Rolle.

**Eine Kategorie statt drei.** Wer bucht, wählt eine Kategorie. Drei Konten würden von ihm verlangen, den Steuersatz der Buchung noch einmal am Konto zu wiederholen, und zwar richtig. Das ist eine Fehlerquelle ohne Gegenwert.

## Verworfene Alternativen

**Unterkonten 4288/0, /7, /19.** Verworfen: nicht im Kontenrahmen, bricht den Rahmenwechsel, wiederholt den Steuersatz an zwei Stellen, und der Nutzen, Vorsteuer aus dem Saldo zu lesen, entfällt, weil Haben sie ohnehin je Buchung führt.

**Bestehende Aufteilung behalten, 4210 für steuerfreie und 4240 für steuerbehaftete Anteile, 4288 nur als Klammer.** Verworfen: Dann steht das Arbeitszimmer in der Auswertung unter „Miete für Geschäftsräume", und die EÜR-Zeile `E6003101` lässt sich nicht mehr aus einer Kategorie bilden, sondern müsste über die Konten 4210 und 4240 zusammengesucht werden. Das ist genau der Zustand, den #2391 beheben soll.

## Folgen

- Die Kategorie bringt das sächliche Konto mit; ein eigenes Konto je Kategorie (`eigenesKonto`, #270) ist für sie nicht nötig und wird ausgeschlossen.
- Die Buchung ohne Beleg (`direkt`) wird ausgeschlossen, weil der Arbeitszimmer-Anteil aus einem Beleg über den Gesamtbetrag entsteht. Die Jahrespauschale ist die benannte Ausnahme: Sie kommt über einen eigenen Buchungsweg mit der Herkunft `pauschaleArbeitszimmer` und ist keine Belegbuchung.
- Zwei Wege führen in `E6003101`, und beide müssen in `euerZuordnung` stehen: die Kategorie der Position (Herkunft `beleg` oder `sonst`, über `journal-euer.ts:141-144`) und die Jahrespauschale (Herkunft `pauschaleArbeitszimmer`, eigene Verzweigung vor der Pauschalen-Erkennung). `journal-euer.ts:84-88` sagt heute „das Arbeitszimmer nur für eine Pauschale, andere Buchungen dort zählen nach dem Konto"; das gilt danach nicht mehr.
- Eine Buchung auf 4288 mit der Herkunft `pauschale` bleibt der Tagespauschale vorbehalten. Sie wird beim Auswerten zu 4287 umgebogen und landet in `E6006405`. Deshalb bekommt die Jahrespauschale eine eigene Herkunft und nicht `pauschale`.
- Die Entscheidung gilt für jede künftige Kategorie: Der Steuersatz hängt an der Buchung, nicht am Konto.
