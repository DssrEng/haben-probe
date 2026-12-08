---
title: "Entscheidung: Privatanteil mit zwei Nachkommastellen"
description: >-
  Entscheidung zu #2623: Der Privatanteil ist am Beleg 0,01 bis 99,99 %, in den Firmendaten 0 bis 100 %, jeweils mit
  höchstens zwei Nachkommastellen. Haben rundet einen eingetippten Satz nicht selbst, der Rückrechner findet den Satz aus
  den Beträgen, und mehr Stellen halten das Speichern an.
---

# Entscheidung: Privatanteil mit zwei Nachkommastellen

**Status:** umgesetzt in [#2723](https://github.com/Speicherstadt/haben/pull/2723), Entscheidung der Maintainer vom 08.12.2026.
**Bezug:** [Rundung des Privatanteils](privatanteil-rundung.md), [Position gehört zu einer Position](positionen-parent-id.md), [Belege: Privatanteil](../belege.md#privatanteil), [Privatanteile in den Firmendaten](../einrichtung.md#privatanteile), [#2623](https://github.com/Speicherstadt/haben/issues/2623).

**Anlass:** Der Privatanteil eines Belegs ließ sich nur in ganzen Prozent erfassen. Wer beruflich und privat nach Köpfen oder nach Tagen teilt, kommt auf Brüche, etwa 81,63 % privat; mit 82 % verschiebt sich die Entnahme um Cents, und der Rückrechner fand den gespeicherten Satz nicht wieder. Für die private Nutzung lässt UStAE 15.2c Abs. 2 die Aufteilung auf einer sachgerechten Schätzung beruhen; Abs. 8 verlangt für den Zuordnungsschlüssel eine sachgerechte und vom Finanzamt überprüfbare Schätzung. Eine Regel für den Satz oder seine Rundung steht in 15.2c nicht.

**Entscheidung:**

- Der Satz hat höchstens zwei Nachkommastellen; das ist eine Festlegung von Haben. Seine Grenzen sind nicht überall dieselben: Am Beleg reicht er von 0,01 bis 99,99 %, weil 0 % keine Unterzeile wäre und 100 % die Kategorie Privatentnahme ist. In den Firmendaten reicht er von 0 bis 100 %, weil eine Vorgabe von 0 % und von 100 % zulässig ist (`prozentZweiStellen` prüft `.min(0).max(100)`, ein leeres Feld wird 0).
- Haben rundet einen eingetippten Satz nicht selbst. Wer mehr Stellen eingibt, sieht am Feld das Ergebnis, etwa „Höchstens zwei Nachkommastellen. Betrieblich 18,37 %, privat 81,63 %.“, und die Eingabe bleibt stehen; gespeichert wird erst, wenn der Satz höchstens zwei Nachkommastellen hat. Für den Weg über die API gilt dasselbe: Eine Vorgabe mit mehr als zwei Nachkommastellen lehnt die Prüfung ab — 81,639 wird nicht zu 81,64 —, statt sie still zu runden.
- Der Rückrechner (`privatanteilInProzent`) sucht erst ganze Prozent und danach Hundertstel. In der Stufe der ganzen Prozent prüft er den gerundeten Quotienten und seine Nachbarn ±2, in der Stufe der Hundertstel den Quotienten in Basispunkten und ±3 darum (`privatanteile.ts`). Der Quotient kann um einen Punkt danebenliegen, weil Brutto und Steuer der Entnahme schon gerundet sind: 58 Cent plus 11 Cent Steuer zu 40 % ergeben 24 plus 4 Cent, der Quotient also 41 %. Zurück kommt der Satz, der nach B2 genau die gespeicherten Beträge ergibt. Die Rückrechnung ist damit die Umkehrung der Buchung und keine Schätzung: Wo kein Satz genau diese Beträge ergibt, bleibt es beim Betrag. Ergeben zwei Sätze dieselben Beträge — 1,00 € netto zu 0 % mit 0,82 € privat bei 82 % wie bei 81,63 % —, gewinnt die einfachere Stufe: erst ganze Prozent, dann Hundertstel, innerhalb einer Stufe zuerst der gerundete Wert und dann der kleinere Nachbar. Es gilt also 82 %, nicht 81,63 %.
- Gerundet wird weiter in einem Schritt: der Satz als Zahl, die Beträge nach B2 ([Rundung des Privatanteils](privatanteil-rundung.md)). An der Rundung der Beträge ändert diese Entscheidung nichts.

**Ablösung eines früheren Beschlusses:** [Position gehört zu einer Position](positionen-parent-id.md) hat für den Privatanteil festgelegt: „**Ein Verweis, kein Prozentsatz.** … Ein gespeicherter Prozentsatz stünde neben dem Betrag und könnte um einen Cent von ihm abweichen.“ Für den Privatanteil ist dieser Beschluss mit dieser Entscheidung überholt. Der Grund, aus dem er ihn fasste, ist gemessen entfallen: Beim Speichern wanderte der Satz (81,63 % wurden 81,62 %), weil Haben ihn neu aus den Beträgen rechnete; seit #2723 wird der Satz aus dem Feld übernommen und nicht mehr gerechnet. Der Betrag bleibt die Quelle — die Entnahme folgt aus der Buchung, der Satz steht daneben und ändert sie nicht. In der Gegenrichtung gilt der Beschluss weiter: Wo kein Satz gespeichert ist, rechnet die Ansicht ihn aus dem Betrag.

**Folgen:**

- Eine gespeicherte Entnahme, die zwei Nachkommastellen braucht, öffnet wieder mit ihrem Satz statt als Betrag; bloßes Speichern verschiebt weiter keinen Cent.
- Vorgaben in den Firmendaten dürfen Kommastellen haben, etwa 81,63 %. Die Auslesung spaltet sie mit derselben Regel ab. Die Spalte `private_share` am Beleg bleibt ganzzahlig, weil dort nur das bisherige Formular schreibt.
- Der Satz wird gespeichert statt beim Öffnen erraten: Die Entnahme-Zeile eines Belegs trägt ihn in `document_splits.private_rate` (Basispunkte, ohne Standardwert), die Vorlage eines Dauerbelegs in ihrer Entnahme-Zeile (`rate` in `amounts`, jsonb). Belege aus der Zeit davor rechnet der Rückrechner beim Öffnen zurück.
- Die Firmendaten ändern ihr Exportformat nicht (`SETTINGS_EXPORT_VERSION` bleibt 18): Ein ganzzahliger Satz bleibt, wie er ist.
- Ein Rückschritt auf ein älteres Image scheitert an einer Vorgabe wie 81,63 %, weil dessen Prüfung ganze Prozent verlangt.

**Was die Quellen hergeben und was nicht:** UStAE 15.2c Abs. 2 lässt die Aufteilung auf einer sachgerechten Schätzung beruhen („Diese Aufteilung kann auf einer sachgerechten Schätzung beruhen“) und rechnet in seinen Beispielen in ganzen Prozenten. Abs. 8 bestimmt den Zuordnungsschlüssel: Der Aufteilungsschlüssel nach § 15 Abs. 4 UStG ist analog anzuwenden, der unternehmerische Nutzungsanteil „im Wege einer sachgerechten und vom Finanzamt überprüfbaren Schätzung“ zu ermitteln. Seine Beispiele tragen zwei Nachkommastellen — Abs. 8 Beispiel 1: 15,25 %, Beispiel 2: 4,76 % und 3,33 % —, ohne eine Rundungsregel zu geben; die Beispiele tragen die zwei Stellen, verlangt sind sie damit nicht. UStAE 15.17 regelt die Vorsteueraufteilung nach § 15 Abs. 4 UStG: Für den Gesamtumsatzschlüssel ist der Prozentsatz der abzugsfähigen Vorsteuern „auf volle Prozentpunkte aufzurunden“ (Abs. 3a Satz 7); der Prozentsatz eines Aufteilungsschlüssels nach einer anderen wirtschaftlichen Zuordnung ist „auf die zweite Nachkommastelle aufzurunden“, ohne die Rundungsregel des Artikel 175 Abs. 1 MwStSystRL (Abs. 3 Satz 6). Beide Sätze runden auf und betreffen die Aufteilung nach § 15 Abs. 4 UStG; sie geben keine kaufmännische Rundung her und taugen nicht als Beleg für Habens Privatanteil. Zwei Nachkommastellen und die Wahl des nächstliegenden Satzes in Hundertsteln sind deshalb eine Festlegung von Haben.

**Quellen:**

- [§ 15 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)
- [UStAE beim BMF](https://www.bundesfinanzministerium.de/Web/DE/Themen/Steuern/Steuerarten/Umsatzsteuer/Umsatzsteuer_Anwendungserlass/umsatzsteuer_anwendungserlass.html): 15.2c Abs. 2 und 8, 15.17 Abs. 3 und 3a
- [#2623](https://github.com/Speicherstadt/haben/issues/2623), [#2723](https://github.com/Speicherstadt/haben/pull/2723)
